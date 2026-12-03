"""Run against separate disposable church and public demo PostgreSQL databases."""

import concurrent.futures
import datetime as dt
import os
import subprocess
import unittest

from scheduling_integration import BASE, Client, ZONE


DEMO = os.environ.get("SHEPHERDMEET_DEMO_TEST_URL", "http://localhost:5211/api")
DEMO_SECOND = os.environ.get("SHEPHERDMEET_SECOND_DEMO_TEST_URL", DEMO)


class DemoTests(unittest.TestCase):
    def session(self, role="parishioner"):
        client = Client(DEMO)
        self.assertEqual(client.request("POST", "/auth/public-demo", {"role": role})[0], 204)
        self.addCleanup(client.request, "POST", "/logout")
        return client

    def data(self, client, path):
        status, data = client.request("GET", path)
        self.assertEqual(status, 200)
        return data

    def db_sql(self, statement):
        database = os.environ["SHEPHERDMEET_DEMO_TEST_DATABASE"]
        return subprocess.check_output(
            ["psql", "-X", "--no-password", "-qAt", "-v", "ON_ERROR_STOP=1", "-d", database, "-c", statement],
            text=True,
        ).strip()

    def test_capacity_and_mutation_budget(self):
        parishioner = self.session()
        self.db_sql("UPDATE demo_control.workspaces SET mutations = 120 WHERE session_id IS NOT NULL")
        self.assertEqual(parishioner.request("POST", "/auth/demo-reset")[0], 429)
        self.assertEqual(parishioner.request("GET", "/appointments")[0], 200)
        self.assertEqual(parishioner.request("POST", "/logout")[0], 200)
        self.db_sql("""
            UPDATE demo_control.workspaces SET session_id = gen_random_uuid(),
                expires_at = 'infinity', idle_until = 'infinity' WHERE session_id IS NULL
            """)
        self.addCleanup(self.db_sql, """
            UPDATE demo_control.workspaces SET session_id = NULL, expires_at = NULL, idle_until = NULL
            WHERE expires_at = 'infinity'
            """)
        self.assertEqual(Client(DEMO).request("POST", "/auth/public-demo", {"role": "admin"})[0], 503)

    def test_entry_points_and_permissions(self):
        visitor = Client(DEMO)
        for route in ("/profile", "/appointments", "/priestavailabilities", "/users"):
            self.assertEqual(visitor.request("GET", route)[0], 401)
        for role in (None, "owner", "ADMIN", ""):
            self.assertEqual(visitor.request("POST", "/auth/public-demo", {"role": role})[0], 400)
        self.assertEqual(visitor.request("POST", "/auth/public-demo", {"role": "admin"},
                                         {"Origin": "https://untrusted.example"})[0], 403)
        self.assertEqual(Client(BASE).request("POST", "/auth/public-demo", {"role": "admin"})[0], 404)

        parishioner = self.session()
        self.assertFalse(self.data(parishioner, "/profile")["isAdmin"])
        self.assertEqual(parishioner.request("DELETE", "/priestavailabilities")[0], 403)
        self.assertEqual(parishioner.request("POST", "/auth/public-demo", {"role": "admin"})[0], 409)
        parishioner.url = DEMO_SECOND
        self.assertTrue(self.data(parishioner, "/profile")["isPublicDemo"])

        admin = self.session("admin")
        self.assertTrue(self.data(admin, "/profile")["isAdmin"])
        self.assertEqual(admin.request("GET", "/users")[0], 403)
        self.assertEqual(admin.request("PUT", "/users/1", {"firstName": "Demo"})[0], 403)
        appointment = next(item for item in self.data(admin, "/appointments") if item["name"] == "Taylor Bell")
        self.assertEqual(admin.request("DELETE", f"/appointments/{appointment['id']}")[0], 204)
        self.assertFalse(any(item["name"] == "Taylor Bell" for item in self.data(admin, "/appointments")))

    def test_concurrent_booking_isolated_from_other_workspaces_and_church(self):
        first = self.session()
        second = self.session()
        slot1 = next(item for item in self.data(first, "/priestavailabilities")
                     if item["isAvailable"] and not item["isBooked"])
        slot2 = next(item for item in self.data(second, "/priestavailabilities")
                     if (item["startDate"], item["startTime"]) == (slot1["startDate"], slot1["startTime"]))

        alternate = Client(DEMO_SECOND)
        alternate.opener = first.opener
        with concurrent.futures.ThreadPoolExecutor(max_workers=2) as pool:
            results = list(pool.map(
                lambda client: client.request("POST", "/appointments", {"availabilityId": slot1["id"]}),
                (first, alternate),
            ))
        self.assertEqual(sorted(status for status, _ in results), [201, 409])
        appointment = next(body for status, body in results if status == 201)
        status, other_appointment = second.request("POST", "/appointments", {"availabilityId": slot2["id"]})
        self.assertEqual(status, 201)
        self.assertNotEqual(appointment["id"], other_appointment["id"])
        self.assertEqual(second.request("DELETE", f"/appointments/{appointment['id']}")[0], 404)

        real_admin, real_parishioner = Client(BASE), Client(BASE)
        self.assertEqual(real_admin.request("POST", "/auth/demo-login", {"role": "admin"})[0], 200)
        self.assertEqual(real_parishioner.request("POST", "/auth/demo-login", {"role": "parishioner"})[0], 200)
        day = dt.date.fromisoformat(slot1["startDate"])
        availability = {
            "startDate": day.isoformat(), "endDate": day.isoformat(), "days": [day.strftime("%A")],
            "startTime": slot1["startTime"] + ":00", "endTime": slot1["endTime"] + ":00", "isAvailable": True,
        }
        self.assertEqual(real_admin.request("POST", "/priestavailabilities", availability)[0], 204)
        real_slot = next(item for item in self.data(real_parishioner, "/priestavailabilities")
                         if (item["startDate"], item["startTime"]) == (slot1["startDate"], slot1["startTime"]))
        status, real = real_parishioner.request("POST", "/appointments", {"availabilityId": real_slot["id"]})
        self.assertEqual(status, 201)
        self.addCleanup(real_parishioner.request, "DELETE", f"/appointments/{real['id']}")
        self.assertEqual(self.db_sql("SELECT count(*) FROM pg_tables WHERE schemaname = 'public'"), "0")
        self.assertFalse(any(item["id"] == real["id"] for item in self.data(first, "/appointments")))
        self.assertEqual(first.request("DELETE", f"/appointments/{real['id']}")[0], 404)
        self.assertNotIn(appointment["id"], [item["id"] for item in self.data(real_parishioner, "/appointments")])
        real_parishioner.url = DEMO
        self.assertEqual(real_parishioner.request("GET", "/profile")[0], 401)
        real_parishioner.url = BASE
        first.url = BASE
        self.assertEqual(first.request("GET", "/profile")[0], 401)
        first.url = DEMO
        self.assertEqual(first.request("POST", "/auth/demo-reset")[0], 204)
        self.assertEqual(first.request("DELETE", f"/appointments/{appointment['id']}")[0], 404)
        self.assertIn(real["id"], [item["id"] for item in self.data(real_parishioner, "/appointments")])
        self.assertEqual(second.request("DELETE", f"/appointments/{other_appointment['id']}")[0], 204)

    def test_admin_availability_and_expired_lease(self):
        admin = self.session("admin")
        slot = next(item for item in self.data(admin, "/priestavailabilities")
                    if item["isAvailable"] and not item["isBooked"])
        date = dt.date.fromisoformat(slot["startDate"])
        payload = {
            "startDate": date.isoformat(), "endDate": date.isoformat(), "days": [date.strftime("%A")],
            "startTime": slot["startTime"] + ":00", "endTime": slot["endTime"] + ":00", "isAvailable": False,
        }
        self.assertEqual(admin.request("POST", "/priestavailabilities", payload)[0], 204)
        self.assertFalse(next(item for item in self.data(admin, "/priestavailabilities")
                              if item["startDate"] == slot["startDate"] and item["startTime"] == slot["startTime"])["isAvailable"])
        real = Client(BASE)
        real_slots = self.data(real, "/priestavailabilities")
        self.assertEqual(admin.request("POST", "/priestavailabilities", {**payload, "startTime": "10:15:00"})[0], 400)
        today = dt.datetime.now(ZONE).date()
        transition = next((today + dt.timedelta(days=i) for i in range(61)
                           if dt.datetime.combine(today + dt.timedelta(days=i), dt.time(1), ZONE).utcoffset()
                           != dt.datetime.combine(today + dt.timedelta(days=i), dt.time(4), ZONE).utcoffset()), None)
        if transition:
            self.assertEqual(admin.request("POST", "/priestavailabilities", {
                "startDate": transition.isoformat(), "endDate": transition.isoformat(),
                "days": [transition.strftime("%A")], "startTime": "01:00:00",
                "endTime": "04:00:00", "isAvailable": True,
            })[0], 400)
        self.assertEqual(self.data(real, "/priestavailabilities"), real_slots)

        self.db_sql("UPDATE demo_control.workspaces SET idle_until = clock_timestamp() WHERE session_id IS NOT NULL")
        self.assertEqual(admin.request("GET", "/profile")[0], 401)
        self.assertEqual(admin.request("DELETE", "/priestavailabilities")[0], 401)
        replacement = self.session("admin")
        self.assertTrue(next(item for item in self.data(replacement, "/priestavailabilities")
                             if item["startDate"] == slot["startDate"] and item["startTime"] == slot["startTime"])["isAvailable"])
        self.assertEqual(replacement.request("POST", "/logout")[0], 200)
        self.assertEqual(replacement.request("GET", "/profile")[0], 401)
        self.assertEqual(self.data(real, "/priestavailabilities"), real_slots)


if __name__ == "__main__":
    unittest.main()
