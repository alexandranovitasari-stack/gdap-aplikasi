-- One read snapshot keeps current status, event count and intervals consistent.
alter function public.gdap_work_order_timeline(text,text) stable;
