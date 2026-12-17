-- The club is in Sorrento Valley, so the date written on a delivery is Pacific
-- time. (It was Eastern, which moved evening orders to the next day.) Nothing
-- else about receive_order changes.

create or replace function public.receive_order(
  p_order_id uuid,
  p_lines jsonb,
  p_close boolean default false,
  p_add_stock boolean default true
)
returns public.purchase_orders
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_order public.purchase_orders;
  v_line public.purchase_order_lines;
  v_entry jsonb;
  v_quantity numeric;
  v_location_id uuid;
begin
  select * into v_order from public.purchase_orders where id = p_order_id for update;
  if not found or not private.can_manage_site(v_order.site_id) then
    raise exception 'Only managers and admins can check in deliveries.' using errcode = '42501';
  end if;
  if v_order.status <> 'ordered' then
    raise exception 'This order is already closed.';
  end if;

  for v_entry in
    select value from jsonb_array_elements(
      case when jsonb_typeof(p_lines) = 'array' then p_lines else '[]'::jsonb end
    )
  loop
    select * into v_line from public.purchase_order_lines
    where id = (v_entry->>'line_id')::uuid and order_id = v_order.id
    for update;
    if not found then
      raise exception 'One of those items is not on this order.';
    end if;
    v_quantity := coalesce((v_entry->>'quantity')::numeric, 0);
    continue when v_quantity = 0;
    if v_quantity < 0 then
      raise exception 'Quantity must be zero or more.';
    end if;

    if coalesce(p_add_stock, true) then
      v_location_id := nullif(v_entry->>'location_id', '')::uuid;
      if v_location_id is null or not exists (
        select 1 from public.locations where id = v_location_id and site_id = v_order.site_id
      ) then
        raise exception 'Choose where % goes.', v_line.item_name;
      end if;
      perform public.record_stock_change(
        v_line.item_id, v_location_id, 'receive', v_quantity * v_line.units_per_pack,
        'Delivery, ordered ' || to_char(v_order.ordered_at at time zone 'America/Los_Angeles', 'Mon FMDD')
      );
    end if;

    update public.purchase_order_lines
    set received_quantity = received_quantity + v_quantity
    where id = v_line.id;
  end loop;

  if coalesce(p_close, false) or not exists (
    select 1 from public.purchase_order_lines
    where order_id = v_order.id and received_quantity < quantity
  ) then
    update public.purchase_orders
    set status = 'received', closed_at = now(), closed_by = auth.uid()
    where id = v_order.id
    returning * into v_order;
  end if;
  return v_order;
end;
$$;
