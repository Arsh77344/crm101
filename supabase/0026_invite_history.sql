-- Removing somebody was blocked by their own invitation: both references to
-- profiles had no delete rule, so the invite row held the person in place.
-- Found by deleting a test user, not by reading the schema.
alter table invites drop constraint if exists invites_accepted_by_fkey;
alter table invites add constraint invites_accepted_by_fkey
  foreign key (accepted_by) references profiles(id) on delete set null;
alter table invites drop constraint if exists invites_created_by_fkey;
alter table invites add constraint invites_created_by_fkey
  foreign key (created_by) references profiles(id) on delete set null;
-- Same for set_by: an owner who had once adjusted somebody's access would
-- otherwise be undeletable.
alter table member_overrides drop constraint if exists member_overrides_set_by_fkey;
alter table member_overrides add constraint member_overrides_set_by_fkey
  foreign key (set_by) references profiles(id) on delete set null;
