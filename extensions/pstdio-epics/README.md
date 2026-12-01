# Epics for Planner

Drag this folder into **Extensions** in a linked project and enable Epics. The companion requires host extension API 0.6.3 and an enabled Project Planner with the Epic type resolver, epic row and detail queries, and stable parent-ID filtering from this branch. Older Desktop or Planner builds need an update.

Open **Tickets** in board mode and group columns by workflow status. Titles in the upper lane are tickets with the project's bound Epic type. Click a title to show its direct non-epic children across statuses. Use its disclosure button to inspect the ticket, priority and linked-ticket count. Other board filters continue to apply to cards. Click the selected title again or clear its chip to restore the current filters.

Epics reuses or creates the Epic option through Planner. If several tags or options match, run `pst pstdio.epics bind` to see the candidates. Run it again with `--tag-id <id>` and, if needed, `--option-id <id>`. The companion stores the binding in project storage.

Disable Epics in **Extensions** to return to the ordinary Tickets board. Tickets, tag options and parent links stay in Planner. Re-enabling Epics reuses the saved binding and starts with no selection.
