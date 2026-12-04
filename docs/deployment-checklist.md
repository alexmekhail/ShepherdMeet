# Demo deployment checklist

- [ ] Create a separate demo project and an empty PostgreSQL database with a
  dedicated credential that has no access to the church database. Confirm the
  demo project has no church secrets or integration credentials.
- [ ] Set the demo settings above. Use HTTPS and same-origin frontend/API routing.
  Provision workspace schemas with `dotnet ShepherdMeet.dll --provision-demo`
  against the dedicated database before serving demo traffic. Run future demo
  schema provisioning with demo traffic disabled.
- [ ] Deploy both containers to the demo project. Check `/api/health` and
  `/api/auth/options`, then start both roles. Verify booking, cancellation,
  an availability edit, reset, exit, cookie scoping, and workspace independence.
- [ ] Deploy the church frontend and backend together. Set `Demo__PublicUrl`
  only after the demo checks pass. Verify production Google sign-in and make
  sure demo cookies do not authenticate on the church origin.
- [ ] To disable public entry, remove `Demo__PublicUrl` from the church
  deployment and disable access to the demo deployment. Removing the links
  alone leaves the demo origin reachable directly.

This change adds no church database migration. Existing church deployments
still need the repository's migrations, including
`20261127180000_ProtectAppointmentSlots`. Apply those explicitly with
`dotnet ShepherdMeet.dll --migrate` under the existing rollout procedure.
