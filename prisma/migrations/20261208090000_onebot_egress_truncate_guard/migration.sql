-- Row guards do not fire for TRUNCATE. Keep request reservations and recipient fences intact.
CREATE FUNCTION guard_onebot_egress_truncate() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'onebot egress reservations cannot be truncated';
END;
$$;

CREATE TRIGGER onebot_egress_request_truncate_guard BEFORE TRUNCATE ON "onebot_egress_requests"
FOR EACH STATEMENT EXECUTE FUNCTION guard_onebot_egress_truncate();

CREATE TRIGGER onebot_egress_fence_truncate_guard BEFORE TRUNCATE ON "onebot_egress_recipient_fences"
FOR EACH STATEMENT EXECUTE FUNCTION guard_onebot_egress_truncate();
