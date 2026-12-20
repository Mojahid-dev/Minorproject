# Study & Progress fixes

1. Phone sessions no longer lose time: abandoned-session cutoff raised from 90 s to 4 h (api/study-sessions/route.ts).
   The timer also holds a screen wake lock while running and checks in when the tab becomes visible again.
2. Timer stays alive on /zohra-ai: StudyTrackerProvider is mounted (headless) in app/(focus)/layout.tsx.
3. Mini-player steps aside while the phone More menu is open (app-shell.tsx emits `zohra:more-menu`).
4. 90-day view: bars grouped by Monday-start week; activity calendar is week-aligned.
5. Summary cards: 3 columns on tablets, 5 on desktop (no orphan card). Tabs have role/aria-selected.

Only these 5 files changed; no database change.
