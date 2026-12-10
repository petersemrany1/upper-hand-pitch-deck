-- Every sales rep can SEE every Hair booking (Appointments tab), Peter 2026-12-10.
-- Changing a booking is still limited to the rep who booked it, or an admin:
-- insert/update/delete keep the old owner rules, and every write RPC already
-- checks can_manage_booking().

CREATE OR REPLACE FUNCTION public.can_view_booking()
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public AS $$
  SELECT EXISTS(SELECT 1 FROM public.booking_sales_actor())
$$;
REVOKE ALL ON FUNCTION public.can_view_booking() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.can_view_booking() TO authenticated, service_role;

-- appointment_reminders: one restrictive FOR ALL policy becomes read-for-team,
-- write-for-owner.
DROP POLICY IF EXISTS "booking reminders scoped to owner" ON public.appointment_reminders;
DROP POLICY IF EXISTS "booking reminders read by sales team" ON public.appointment_reminders;
DROP POLICY IF EXISTS "booking reminders insert by owner" ON public.appointment_reminders;
DROP POLICY IF EXISTS "booking reminders update by owner" ON public.appointment_reminders;
DROP POLICY IF EXISTS "booking reminders delete by owner" ON public.appointment_reminders;
CREATE POLICY "booking reminders read by sales team" ON public.appointment_reminders AS RESTRICTIVE
  FOR SELECT TO authenticated USING ((SELECT public.can_view_booking()));
CREATE POLICY "booking reminders insert by owner" ON public.appointment_reminders AS RESTRICTIVE
  FOR INSERT TO authenticated WITH CHECK (public.can_manage_booking(appointment_id));
CREATE POLICY "booking reminders update by owner" ON public.appointment_reminders AS RESTRICTIVE
  FOR UPDATE TO authenticated USING (public.can_manage_booking(appointment_id)) WITH CHECK (public.can_manage_booking(appointment_id));
CREATE POLICY "booking reminders delete by owner" ON public.appointment_reminders AS RESTRICTIVE
  FOR DELETE TO authenticated USING (public.can_manage_booking(appointment_id));

-- clinic_appointments: same split. Clinic users still only see their clinic.
DROP POLICY IF EXISTS "appointment owner or own clinic" ON public.clinic_appointments;
DROP POLICY IF EXISTS "appointment read by sales team or own clinic" ON public.clinic_appointments;
DROP POLICY IF EXISTS "appointment insert by owner or own clinic" ON public.clinic_appointments;
DROP POLICY IF EXISTS "appointment update by owner or own clinic" ON public.clinic_appointments;
DROP POLICY IF EXISTS "appointment delete by owner or own clinic" ON public.clinic_appointments;
CREATE POLICY "appointment read by sales team or own clinic" ON public.clinic_appointments AS RESTRICTIVE
  FOR SELECT TO authenticated USING (
    (SELECT public.can_view_booking())
    OR clinic_id = (SELECT public.current_clinic_id())
  );
CREATE POLICY "appointment insert by owner or own clinic" ON public.clinic_appointments AS RESTRICTIVE
  FOR INSERT TO authenticated WITH CHECK (
    public.is_clinic_user_for(clinic_id)
    OR EXISTS(SELECT 1 FROM public.booking_sales_actor() s WHERE s.role='admin' OR s.id=booking_rep_id)
  );
CREATE POLICY "appointment update by owner or own clinic" ON public.clinic_appointments AS RESTRICTIVE
  FOR UPDATE TO authenticated USING (
    EXISTS (SELECT 1 FROM public.booking_sales_actor() s WHERE s.role='admin')
    OR booking_rep_id IN (SELECT s.id FROM public.booking_sales_actor() s)
    OR clinic_id = (SELECT public.current_clinic_id())
  ) WITH CHECK (
    public.is_clinic_user_for(clinic_id)
    OR EXISTS(SELECT 1 FROM public.booking_sales_actor() s WHERE s.role='admin' OR s.id=booking_rep_id)
  );
CREATE POLICY "appointment delete by owner or own clinic" ON public.clinic_appointments AS RESTRICTIVE
  FOR DELETE TO authenticated USING (
    EXISTS (SELECT 1 FROM public.booking_sales_actor() s WHERE s.role='admin')
    OR booking_rep_id IN (SELECT s.id FROM public.booking_sales_actor() s)
    OR clinic_id = (SELECT public.current_clinic_id())
  );

-- Read-only history shown on each booking card.
DROP POLICY IF EXISTS "sales read own reschedules" ON public.appointment_reschedules;
CREATE POLICY "sales read own reschedules" ON public.appointment_reschedules
  FOR SELECT TO authenticated USING ((SELECT public.can_view_booking()));

DROP POLICY IF EXISTS "sales read own confirmations" ON public.appointment_confirmation_events;
CREATE POLICY "sales read own confirmations" ON public.appointment_confirmation_events
  FOR SELECT TO authenticated USING ((SELECT public.can_view_booking()));

DROP POLICY IF EXISTS "sales read own callbacks" ON public.appointment_confirmation_callbacks;
CREATE POLICY "sales read own callbacks" ON public.appointment_confirmation_callbacks
  FOR SELECT TO authenticated USING ((SELECT public.can_view_booking()));

DROP POLICY IF EXISTS reminder_deliveries_read ON public.appointment_reminder_deliveries;
CREATE POLICY reminder_deliveries_read ON public.appointment_reminder_deliveries
  FOR SELECT TO authenticated USING ((SELECT public.can_view_booking()));

DROP POLICY IF EXISTS appointment_ai_calls_read ON public.appointment_ai_calls;
CREATE POLICY appointment_ai_calls_read ON public.appointment_ai_calls
  FOR SELECT TO authenticated USING ((SELECT public.can_view_booking()));
