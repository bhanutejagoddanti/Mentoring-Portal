# Debug account cleanup

The checklist said "4 debug test accounts show up as AI mentor matches". A
read-only check of the live Supabase project on the day of this cleanup found
**18 script-created accounts plus 2 manually created test/demo accounts**. They
are all approved/active, so they appear in the mentor catalogue and AI matches.

## What was found

Script-created (safe to remove) - 18:

- `dbg_mentor_1794549478@iitm.ac.in`, `dbg_mentor_1794550009@iitm.ac.in`
- `dbg_student_1794549478@iitm.ac.in`, `dbg_student_1794550009@iitm.ac.in`
- `roster_mentor_1794551044@iitm.ac.in`, `roster_student_1794551044@iitm.ac.in`
- 5 `qa_mentor_*@iitm.ac.in` and 5 `qa_student_*@iitm.ac.in`
- `e2e_mentor_1794246764390@iitm.ac.in`, `e2e_student_1794246626396@iitm.ac.in`

Manual/demo (optional) - 2:

- `demomentoriitm@iitm.ac.in` (mentor)
- `teststudent99@iitm.ac.in` (student)

Preserved canonical logins: `student@iitm.ac.in`, `mentor@iitm.ac.in`,
`admin@iitm.ac.in`.

## Executed

The 18 script-created accounts were deleted from the live project on
2026-12-03 via the Supabase admin API (`auth.admin.delete_user`), which cascades
the same way as the SQL. A JSON record of the deleted profile rows was saved to
`backups/deleted-debug-accounts-<timestamp>.json` (gitignored).

Remaining `user_profiles` (6):

- `admin@iitm.ac.in` (IIC Admin)
- `mentor@iitm.ac.in` (Arjun Nair)
- `demomentoriitm@iitm.ac.in` (Arjun Nair Demo - kept by choice)
- `student@iitm.ac.in` (Ananya Menon)
- `teststudent99@iitm.ac.in` (Test Student - kept by choice)
- `bhanutejagoddanti@gmail.com` (real user)

`demomentoriitm@iitm.ac.in` is still an approved/active mentor and will appear
in mentor matches. If that is not wanted, run Step 3 of
`backend/sql/delete_debug_accounts.sql` (or delete that one account in the
Supabase dashboard).

## How to run (kept for future cleanups)

1. Open the Supabase **SQL Editor**.
2. Run `backend/sql/delete_debug_accounts.sql`.
   - Step 1 is a read-only preview. Confirm the list.
   - Step 2 deletes script-created accounts (cascades to their profiles and
     dependent test rows).
   - Step 3 is commented out; uncomment only if the two manual demo accounts are
     no longer needed.
3. Re-run the final `SELECT role, count(*) ...` to confirm the remaining counts.

## Notes

- Deleting from `auth.users` cascades to `public.user_profiles` because the FK is
  `on delete cascade`. Any mentorships/messages owned by these synthetic accounts
  are test data and will be removed too.
- Do this **after** the pre-demo backup if you want the option to restore.
- If you prefer not to delete `demomentoriitm`/`teststudent99`, leave Step 3
  commented out.
