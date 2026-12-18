Local web pilot only. Dedicated Vite entry and explicit flag isolate the guide and production. Keep files and offers in tab memory, preferences scoped by synthetic user and profile. Review immutable snapshots before local effects.

## Integration boundary

Run the Vite dev server with VITE_MOTI_AGENT_PILOT=1 and open /moti-agent.html. The profile selector is a fixture only. No app entry imports this page.

| Area                                  | Local coverage                                                                                                         | Pending                                                                                                                                                            |
| ------------------------------------- | ---------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| save_camp, save_course, save_activity | Create, reopen, edit, delete simulated records with confirmation and expiry. Test each via Agent.test.tsx.             | Map form strings to role-specific MCP args. Resolve real locations, schedules, teams, packages, enrollment restrictions and version conflicts.                     |
| plan                                  | Example Romanian price, places and deposit, then field updates like Program: luni 18.                                  | Use verified session, requestId and accountId. Select one of 2–4 drafts before prepare. Use server effects, version, expiry and confirmationId for confirm/cancel. |
| Media                                 | First photo is cover. Move photos up to reorder or replace cover. Validate declared type and size only.                | Bind heroFileId and fileId to authorized uploads, set_rules_file and add_gallery_photo with consent. Never forward files to model.                                 |
| Memory and usage                      | Approved sample location per demo user/profile in browser. Synthetic 10 bani per proposal/update, tab budget 100 bani. | memory.get/set/delete by locationId, server month, usedBani, reservedBani, budgetBani, warning, blocked and billableBani (zero in pilot).                          |
| Other operations                      | None                                                                                                                   | History with confirmationId, created, status, outcome, partial retry, search, reuse, activation, sessions, attendance, announcements and collections.              |

At the authenticated prepare boundary for all three save tools, send args.intent=create with heroFileId and no id, or args.intent=update with the existing UUID id. Keep local item keys out of create requests. The local form is never a wire payload.
