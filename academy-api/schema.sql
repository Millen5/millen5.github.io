create table if not exists assets(product text primary key, payload jsonb not null);
create table if not exists sessions(hash text primary key, uid text not null, expires timestamptz not null default now()+interval '6 hours');
create table if not exists orders(id uuid primary key default gen_random_uuid(),network text not null,uid text not null,product text not null,amount int not null,memo text not null,pid text unique,tx text unique,paid boolean not null default false, unique(network,uid,product));
