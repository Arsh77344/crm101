-- Takes out everything add.sql put in, and nothing else.
begin;
alter table orders disable trigger user;
delete from orders where order_id::text like '5a5a5a5a-%';
delete from links where link_id::text like '5a5a5a5a-%';
delete from campaign_posts where post_id::text like '5a5a5a5a-%';
delete from campaign_threads where thread_id::text like '5a5a5a5a-%';
delete from campaigns where campaign_id::text like '5a5a5a5a-%';
delete from products where product_id::text like '5a5a5a5a-%';
alter table orders enable trigger user;
commit;
