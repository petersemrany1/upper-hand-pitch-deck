-- To Do is personal: each person sees and changes only the tasks and lists
-- they made. Nobody else can read them, admins included (Peter's rule: Nina
-- can't see his, he can't see hers, Bec can't see either).
-- Clinic and firm chase requests are shared work and are not affected.

-- Every row has an owner; new rows always belong to whoever creates them.
UPDATE public.portal_todos t SET created_by = u.id
  FROM auth.users u WHERE t.created_by IS NULL AND lower(u.email) = lower(t.created_by_email);
DELETE FROM public.portal_todos WHERE created_by IS NULL;
DELETE FROM public.portal_todo_lists WHERE created_by IS NULL;
ALTER TABLE public.portal_todos ALTER COLUMN created_by SET DEFAULT auth.uid();
ALTER TABLE public.portal_todos ALTER COLUMN created_by SET NOT NULL;
ALTER TABLE public.portal_todo_lists ALTER COLUMN created_by SET DEFAULT auth.uid();
ALTER TABLE public.portal_todo_lists ALTER COLUMN created_by SET NOT NULL;

CREATE INDEX IF NOT EXISTS portal_todos_owner_idx ON public.portal_todos (created_by);
CREATE INDEX IF NOT EXISTS portal_todo_lists_owner_idx ON public.portal_todo_lists (created_by);

-- Tasks: owner only. A task can only go into one of the owner's own lists.
DROP POLICY IF EXISTS portal_todos_staff_all ON public.portal_todos;
DROP POLICY IF EXISTS portal_todos_owner_all ON public.portal_todos;
CREATE POLICY portal_todos_owner_all ON public.portal_todos
  FOR ALL TO authenticated
  USING (created_by = auth.uid())
  WITH CHECK (
    created_by = auth.uid()
    AND (list_id IS NULL OR EXISTS (
      SELECT 1 FROM public.portal_todo_lists l WHERE l.id = list_id AND l.created_by = auth.uid()))
  );

-- Lists: owner only.
DROP POLICY IF EXISTS portal_todo_lists_staff_all ON public.portal_todo_lists;
DROP POLICY IF EXISTS portal_todo_lists_owner_all ON public.portal_todo_lists;
CREATE POLICY portal_todo_lists_owner_all ON public.portal_todo_lists
  FOR ALL TO authenticated
  USING (created_by = auth.uid())
  WITH CHECK (created_by = auth.uid());

REVOKE ALL ON public.portal_todos FROM anon;
REVOKE ALL ON public.portal_todo_lists FROM anon;

NOTIFY pgrst, 'reload schema';
