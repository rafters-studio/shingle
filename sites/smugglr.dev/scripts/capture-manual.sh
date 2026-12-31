#!/usr/bin/env bash
# Captures the output blocks of the smugglr manual and of the home page's
# summary band from one run of a smugglr release binary. Each block lands in
# <out dir>/<name>.txt exactly as a page prints it: the "$ command" lines, then
# what the binary wrote (stdout and stderr). Nothing is typed.
#
# Every scenario runs in its own directory with its own config directory, and
# the command shown is the command that ran.
#
# Usage:  capture-manual.sh <dir holding smugglr> <empty scratch dir> <out dir>
# Then:   node scripts/blocks-to-json.mjs <out dir> src/smugglr/manual-output.json
set -u
BIN="$1"; W="$2"; OUT="$3"
mkdir -p "$OUT" "$W"
W="$(cd "$W" && pwd)"; OUT="$(cd "$OUT" && pwd)"
export PATH="$BIN:$PATH" HOME="$W/home"
mkdir -p "$HOME"

CUR=""; RC=0
begin() { CUR="$OUT/$1.txt"; : > "$CUR"; }
# run <command>: print "$ command", run it, keep its exit status in RC.
run() { printf '$ %s\n' "$1" >> "$CUR"; sh -c "$1" >> "$CUR" 2>&1; RC=$?; }
# status: print "$ echo $?" and the exit status of the last run.
status() { printf '$ echo $?\n%s\n' "$RC" >> "$CUR"; }
# quiet <command>: set the scene without it being a block.
quiet() { sh -c "$1" >/dev/null 2>&1; }
scene() { SCENE="$W/$1"; mkdir -p "$SCENE"; cd "$SCENE" || exit 1; export XDG_CONFIG_HOME="$SCENE/config"; mkdir -p "$XDG_CONFIG_HOME/smugglr"; }
mkshop() { sqlite3 "$1" "create table products (sku text primary key, name text not null, price integer not null);"; }
SEED="insert into products values ('sku-0107','kettle',2400),('sku-0233','mug',800),('sku-0412','teapot',3100);"

# ---- shop: a first sync, edits that cross, then a conflict
scene shop; mkdir laptop server; mkshop laptop/shop.db; mkshop server/shop.db
sqlite3 laptop/shop.db "$SEED"
begin first_dry; run 'smugglr sync laptop/shop.db server/shop.db --dryrun'
begin first_run; run 'smugglr sync laptop/shop.db server/shop.db'; status
begin in_step;   run 'smugglr sync laptop/shop.db server/shop.db'
sqlite3 laptop/shop.db "update products set price=2600 where sku='sku-0107'; delete from products where sku='sku-0233';"
sqlite3 server/shop.db "insert into products values ('sku-0500','tray',1500);"
begin moved_dry;     run 'smugglr sync laptop/shop.db server/shop.db --dryrun'
begin moved_json;    run 'smugglr sync laptop/shop.db server/shop.db --json'
begin moved_in_step; run 'smugglr sync laptop/shop.db server/shop.db'
sqlite3 laptop/shop.db "update products set price=3300 where sku='sku-0412';"
sqlite3 server/shop.db "update products set price=3200 where sku='sku-0412';"
begin stop;         run 'smugglr sync laptop/shop.db server/shop.db'; status
begin stop_json;    run 'smugglr sync laptop/shop.db server/shop.db --json'
begin unknown_type; run 'smugglr sync laptop/shop.db server/shop.db --sync-type hub 2>&1 | head -1'
begin watch_zero;   run 'smugglr sync laptop/shop.db server/shop.db --watch 0 2>&1 | head -1'
begin d1_missing;   run 'smugglr sync laptop/shop.db d1://shop 2>&1 | head -1'
begin source_dry;   run 'smugglr sync laptop/shop.db server/shop.db --sync-mode source --dryrun'
begin source_run;   run 'smugglr sync laptop/shop.db server/shop.db --sync-mode source'

# ---- partial: one table moves, another stops
scene partial; mkdir a b
for d in a b; do mkshop $d/shop.db; sqlite3 $d/shop.db "create table orders (id text primary key, sku text not null);"; done
sqlite3 a/shop.db "$SEED insert into orders values ('o1','sku-0107');"
quiet 'smugglr sync a/shop.db b/shop.db'
sqlite3 a/shop.db "update products set price=3300 where sku='sku-0412'; insert into orders values ('o2','sku-0233');"
sqlite3 b/shop.db "update products set price=3200 where sku='sku-0412';"
begin partial; run 'smugglr sync a/shop.db b/shop.db'; status

# ---- steering: a table with an updated_at column
scene steer; mkdir laptop server
for d in laptop server; do sqlite3 $d/shop.db "create table products (sku text primary key, name text not null, price integer not null, updated_at integer not null);"; done
sqlite3 laptop/shop.db "insert into products values ('sku-0107','kettle',2400,100),('sku-0412','teapot',3100,100);"
quiet 'smugglr sync laptop/shop.db server/shop.db'
sqlite3 laptop/shop.db "update products set price=3300, updated_at=300 where sku='sku-0412';"
sqlite3 server/shop.db "update products set price=3200, updated_at=200 where sku='sku-0412';"
begin last_nosteer; run 'smugglr sync laptop/shop.db server/shop.db --sync-mode last | head -1'
printf 'steering = "updated_at"\n' > "$XDG_CONFIG_HOME/smugglr/config.toml"
begin last_dry; run 'smugglr sync laptop/shop.db server/shop.db --sync-mode last --dryrun'
begin last_run; run 'smugglr sync laptop/shop.db server/shop.db --sync-mode last'

# ---- shapes: audit has a column the other place lacks
scene shape; mkdir laptop server
for d in laptop server; do mkshop $d/shop.db; sqlite3 $d/shop.db "create table audit (id text primary key);"; done
sqlite3 laptop/shop.db "$SEED"
quiet 'smugglr sync laptop/shop.db server/shop.db'
sqlite3 laptop/shop.db "alter table audit add column who text;"
begin shape;       run 'smugglr sync laptop/shop.db server/shop.db'; status
begin shape_json;  run 'smugglr sync laptop/shop.db server/shop.db --json'
begin shape_table; run 'smugglr sync laptop/shop.db server/shop.db --table products'
printf 'ignore = ["audit"]\n' > "$XDG_CONFIG_HOME/smugglr/config.toml"
begin ignored; run 'smugglr sync laptop/shop.db server/shop.db'

# ---- too much: max_wire trips on two small rows
scene wire; mkdir laptop server; mkshop laptop/shop.db; mkshop server/shop.db
sqlite3 laptop/shop.db "insert into products values ('sku-0107','kettle',2400),('sku-0233','mug',800);"
printf 'max_wire = "10 B"\n' > "$XDG_CONFIG_HOME/smugglr/config.toml"
begin too_much; run 'smugglr sync ./laptop/shop.db ./server/shop.db | sed "s#$PWD#.#g"'

# ---- stash and retrieve
scene stash; mkdir a b; mkshop a/shop.db; mkshop b/shop.db
sqlite3 a/shop.db "$SEED"
openssl rand -hex 32 > shop.key
begin stash;    run 'smugglr stash a/shop.db blobs --key-file shop.key --node laptop --whole'
begin retrieve; run 'smugglr retrieve b/shop.db blobs --key-file shop.key --node phone'; status
begin retrieve_again;     run 'smugglr retrieve b/shop.db blobs --key-file shop.key --node phone'
begin sync_after_retrieve; run 'smugglr sync a/shop.db b/shop.db'

# ---- a change dropped inside the graveyard window, then replayed
scene drop; mkdir a b
for d in a b; do sqlite3 $d/shop.db "create table notes (id text primary key, body text not null);"; done
openssl rand -hex 32 > shop.key
sqlite3 a/shop.db "insert into notes values ('n1','first note');"
quiet 'smugglr stash a/shop.db blobs --key-file shop.key --node laptop --whole'
quiet 'smugglr retrieve b/shop.db blobs --key-file shop.key --node phone'
sqlite3 a/shop.db "delete from notes where id='n1';"
quiet 'smugglr stash a/shop.db blobs --key-file shop.key --node laptop'
quiet 'smugglr retrieve b/shop.db blobs --key-file shop.key --node phone'
sqlite3 a/shop.db "insert into notes values ('n1','back again');"
BLOB=$(smugglr stash a/shop.db blobs --key-file shop.key --node laptop 2>&1 | tail -1)
begin retrieve_drop; run "smugglr retrieve b/shop.db $BLOB --key-file shop.key --node phone"
HASH=$(grep -o 'change [0-9a-f]\{64\}' "$CUR" | head -1 | cut -d' ' -f2)
begin retrieve_replay; run "smugglr retrieve b/shop.db --key-file shop.key --node phone --replay $HASH"; status

# ---- foreign keys: a parent deleted with its children, children first
scene fkorder; mkdir laptop server
for d in laptop server; do sqlite3 $d/shop.db "create table customers (id text primary key, name text not null); create table orders (id text primary key, customer text not null references customers(id));"; done
sqlite3 laptop/shop.db "insert into customers values ('c1','ada'),('c2','bo'); insert into orders values ('o1','c1'),('o2','c2');"
quiet 'smugglr sync laptop/shop.db server/shop.db'
sqlite3 laptop/shop.db "delete from orders where id='o1'; delete from customers where id='c1';"
begin fk_order_dry; run 'smugglr sync laptop/shop.db server/shop.db --dryrun'
begin fk_order_run; run 'smugglr sync laptop/shop.db server/shop.db'; status

# ---- foreign keys: a delete held while a table that references it is not synced in full
scene fkhold; mkdir laptop server
for d in laptop server; do sqlite3 $d/shop.db "create table customers (id text primary key, name text not null); create table orders (id text primary key, customer text not null references customers(id) on delete cascade);"; done
sqlite3 laptop/shop.db "insert into customers values ('c1','ada'),('c2','bo'); insert into orders values ('o1','c1'),('o2','c2');"
quiet 'smugglr sync laptop/shop.db server/shop.db'
sqlite3 laptop/shop.db "delete from orders where id='o1'; delete from customers where id='c1';"
begin fk_hold;      run 'smugglr sync laptop/shop.db server/shop.db --table customers'; status
begin fk_hold_done; run 'smugglr sync laptop/shop.db server/shop.db'; status

# ---- foreign keys: a row whose referenced row the other place does not hold stops by name, then is settled
scene fkstop; mkdir laptop server
for d in laptop server; do sqlite3 $d/shop.db "create table customers (id text primary key, name text not null); create table orders (id text primary key, customer text not null references customers(id) on delete cascade);"; done
sqlite3 laptop/shop.db "insert into customers values ('c1','ada'),('c2','bo'); insert into orders values ('o1','c1'),('o2','c2');"
quiet 'smugglr sync laptop/shop.db server/shop.db'
sqlite3 laptop/shop.db "delete from orders where id='o1'; delete from customers where id='c1';"
sqlite3 server/shop.db "update orders set customer='c1' where id='o2';"
begin fk_stop_dry; run 'smugglr sync laptop/shop.db server/shop.db --dryrun'; status
begin fk_stop;     run 'smugglr sync laptop/shop.db server/shop.db'; status
sqlite3 laptop/shop.db "insert into customers values ('c1','ada');"
begin fk_settled; run 'smugglr sync laptop/shop.db server/shop.db'; status
begin fk_settled_again; run 'smugglr sync laptop/shop.db server/shop.db'; status

# ---- the 2jz-gte engine: one date per table, last_sync, kept in the config
mknotes() { sqlite3 "$1" "create table notes (id text primary key, body text not null, updated_at text);"; }
NOTES="insert into notes values ('n1','one','2026-12-20T09:00:00.000Z'),('n2','two','2026-12-21T09:00:00.000Z'),('n3','three','2026-12-22T09:00:00.000Z');"
twoj() { printf 'engine = "2jz-gte"\nsteering = "updated_at"\n' > "$XDG_CONFIG_HOME/smugglr/config.toml"; }
CFG='config/smugglr/config.toml'

scene lastsync; mkdir laptop server; mknotes laptop/shop.db; mknotes server/shop.db
sqlite3 laptop/shop.db "$NOTES"; twoj
begin ls_first;  run 'smugglr sync laptop/shop.db server/shop.db'
begin ls_config; run "sed \"s#\$PWD#.#g\" $CFG"
sqlite3 server/shop.db "insert into notes values ('n0','late','2026-12-01T09:00:00.000Z');"
begin ls_behind; run 'smugglr sync laptop/shop.db server/shop.db'
begin ls_back;   run "sed -i.bak 's/^notes = .*/notes = \"2026-12-01T00:00:00.000Z\"/' $CFG"; run 'smugglr sync laptop/shop.db server/shop.db'
sqlite3 server/shop.db "insert into notes values ('n00','later still','2026-11-01T09:00:00.000Z');"
begin ls_remove; run "sed -i.bak '/^notes = /d' $CFG"; run 'smugglr sync laptop/shop.db server/shop.db'

# ---- the 2jz-gte engine carries no deletes
scene nodelete; mkdir laptop server; mknotes laptop/shop.db; mknotes server/shop.db
sqlite3 laptop/shop.db "$NOTES"; twoj
quiet 'smugglr sync laptop/shop.db server/shop.db'
sqlite3 laptop/shop.db "delete from notes where id in ('n1','n3');"
begin del_sync; run 'smugglr sync laptop/shop.db server/shop.db'
run 'sqlite3 laptop/shop.db "select id from notes order by id"'; run 'sqlite3 server/shop.db "select id from notes order by id"'
sqlite3 laptop/shop.db "insert into notes values ('n4','four',null);"
begin del_whole; run 'smugglr sync laptop/shop.db server/shop.db'
run 'sqlite3 laptop/shop.db "select id from notes order by id"'

# ---- dates in a steering column: day first, with and without format
scene dates; mkdir laptop server
for d in laptop server; do sqlite3 $d/shop.db "create table notes (id text primary key, body text not null, modified text);"; done
sqlite3 laptop/shop.db "insert into notes values ('n1','laptop edit','03/04/2026');"
sqlite3 server/shop.db "insert into notes values ('n1','server edit','20/03/2026');"
printf 'engine = "2jz-gte"\nsteering = "modified"\n' > "$XDG_CONFIG_HOME/smugglr/config.toml"
begin date_noformat; run 'smugglr sync laptop/shop.db server/shop.db'; status
printf 'engine = "2jz-gte"\nsteering = "modified"\nformat = "%%d/%%m/%%Y"\n' > "$XDG_CONFIG_HOME/smugglr/config.toml"
begin date_format; run 'smugglr sync laptop/shop.db server/shop.db'; run 'sqlite3 server/shop.db "select * from notes"'
sqlite3 laptop/shop.db "insert into notes values ('n2','new','2026-04-05');"
begin date_misfit; run 'smugglr sync laptop/shop.db server/shop.db'
printf 'steering = "modified"\nformat = "%%H:%%M"\n' > "$XDG_CONFIG_HOME/smugglr/config.toml"
begin date_badformat; run "smugglr sync laptop/shop.db server/shop.db 2>&1 | sed \"s#\$PWD#.#g\""
printf 'engine = "fast"\n' > "$XDG_CONFIG_HOME/smugglr/config.toml"
begin engine_unknown; run "smugglr sync laptop/shop.db server/shop.db 2>&1 | sed \"s#\$PWD#.#g\""

# ---- hosted places: libSQL (a local sqld) and rqlite (a local rqlited), on
# the ports the pages show. Needs sqld, rqlited and rqlite on PATH; no token or
# password of the caller's reaches a run.
unset LIBSQL_AUTH_TOKEN RQLITE_AUTH CLOUDFLARE_ACCOUNT_ID CLOUDFLARE_API_TOKEN
mkmusic() { sqlite3 "$1" "create table artist (id text primary key, name text not null); create table album (id text primary key, artist_id text not null references artist(id) on delete cascade, title text not null, price real not null);"; }
MUSIC="insert into artist values ('bjork','Björk'),('nina','Nina Simone'),('sade','Sade'); insert into album values ('homogenic','bjork','Homogenic',19.99),('pastel','nina','Pastel Blues',24.95),('diamond','sade','Diamond Life',12.0);"
listening() { for _ in $(seq 1 100); do python3 -c "import socket;socket.create_connection(('127.0.0.1',$1),0.2)" 2>/dev/null && return 0; sleep 0.2; done; echo "nothing listens on $1" >&2; exit 1; }
for port in 8080 4001 4002; do
  if python3 -c "import socket;socket.create_connection(('127.0.0.1',$port),0.2)" 2>/dev/null; then echo "port $port is taken" >&2; exit 1; fi
done
SERVERS=""; trap 'kill $SERVERS 2>/dev/null' EXIT

scene libsql
mkmusic shop.db; sqlite3 shop.db "$MUSIC"
sqld --db-path "$SCENE/sqld" --http-listen-addr 127.0.0.1:8080 > sqld.log 2>&1 & SERVERS="$SERVERS $!"
listening 8080
begin libsql_no_tables; run "smugglr sync shop.db 'libsql://127.0.0.1:8080?tls=0'"; status
# The tables, which smugglr never makes: the schema of the shop, sent to the server.
python3 - <<'PY'
import json, sqlite3, urllib.request
db = sqlite3.connect("shop.db")
statements = [sql for (sql,) in db.execute("select sql from sqlite_master where type='table' order by rowid")]
body = {"requests": [{"type": "execute", "stmt": {"sql": sql}} for sql in statements] + [{"type": "close"}]}
urllib.request.urlopen(urllib.request.Request("http://127.0.0.1:8080/v2/pipeline", json.dumps(body).encode(), {"content-type": "application/json"}))
PY
begin libsql_dry;     run "smugglr sync shop.db 'libsql://127.0.0.1:8080?tls=0' --dryrun"
begin libsql_run;     run "smugglr sync shop.db 'libsql://127.0.0.1:8080?tls=0'"; status
begin libsql_in_step; run "smugglr sync shop.db 'libsql://127.0.0.1:8080?tls=0'"
begin libsql_missing; run 'smugglr sync shop.db libsql://shop-ada.turso.io 2>&1 | head -1'

scene rqlite
mkmusic shop.db; sqlite3 shop.db "$MUSIC"
rqlited -node-id 1 -http-addr 127.0.0.1:4001 -raft-addr 127.0.0.1:4002 "$SCENE/data" > rqlited.log 2>&1 & SERVERS="$SERVERS $!"
listening 4001
# The node answers before it has a leader; /readyz says when it has.
for _ in $(seq 1 150); do python3 -c "import urllib.request;urllib.request.urlopen('http://127.0.0.1:4001/readyz',timeout=1)" 2>/dev/null && break; sleep 0.2; done
sqlite3 shop.db "select sql || ';' from sqlite_master where type='table' order by rowid" | rqlite -H 127.0.0.1 -p 4001 >/dev/null
begin rqlite_run;     run "smugglr sync shop.db 'rqlite://127.0.0.1:4001?tls=0'"; status
begin rqlite_in_step; run "smugglr sync shop.db 'rqlite://127.0.0.1:4001?tls=0'"
kill $SERVERS 2>/dev/null

# ---- discover, exec and the version
scene discover; mkdir laptop server
for d in laptop server; do mkshop $d/shop.db; done
sqlite3 laptop/shop.db "$SEED"
begin version;  run 'smugglr --version'
begin discover; run 'smugglr sync laptop/shop.db server/shop.db --discover'; status
sqlite3 laptop/shop.db "create table audit (id text primary key, who text);"
sqlite3 server/shop.db "create table audit (id text primary key);"
begin discover_stop; run 'smugglr sync laptop/shop.db server/shop.db --discover'; status
begin exec_read; run 'smugglr exec laptop/shop.db --read'
sed -i.bak "s#$SCENE#.#g" "$OUT/discover.txt" "$OUT/discover_stop.txt" "$OUT/exec_read.txt" && rm -f "$OUT"/discover*.bak "$OUT"/exec_read.txt.bak

# ---- the mesh: two nodes on one machine, each with its own port and a
# hostname shim, naming each other in `peers`
scene mesh
mkdir -p puck/shim rzr/shim
smugglr mesh keygen --key-file ./mesh.key > keygen.out 2>&1
begin mesh_keygen; printf '$ smugglr mesh keygen --key-file ./mesh.key\n' >> "$CUR"; cat keygen.out >> "$CUR"
cp mesh.key loose.key; chmod 644 loose.key
begin mesh_loose; run 'chmod 644 ./loose.key'; run 'smugglr mesh ./puck/node.db --key-file ./loose.key'; status
rm -f loose.key
for n in puck rzr; do
  printf '#!/bin/sh\necho %s\n' "$n" > "$n/shim/hostname"; chmod +x "$n/shim/hostname"
  sqlite3 "$n/node.db" "create table notes (id text primary key, body text not null);"
  mkdir -p "$n/config/smugglr"
done
printf 'port = 31401\npeers = ["127.0.0.1:31402"]\n' > puck/config/smugglr/config.toml
printf 'port = 31402\npeers = ["127.0.0.1:31401"]\ngraveyard = 3\n' > rzr/config/smugglr/config.toml
start() { # start <node> <log>
  ( cd "$SCENE/$1" && PATH="$SCENE/$1/shim:$PATH" XDG_CONFIG_HOME="$SCENE/$1/config" HOME="$SCENE/$1" \
      exec smugglr mesh ./node.db --key-file ../mesh.key > "$SCENE/$1/$2" 2>&1 ) &
  echo $!
}
PUCK=$(start puck out.log); RZR=$(start rzr out.log)
sleep 3
begin mesh_start
printf '$ smugglr mesh ./node.db --key-file ../mesh.key   # on puck\n' >> "$CUR"; head -1 puck/out.log >> "$CUR"
printf '$ smugglr mesh ./node.db --key-file ../mesh.key   # on rzr\n' >> "$CUR"; head -1 rzr/out.log >> "$CUR"

(cd puck && sqlite3 ./node.db "insert into notes values('n1','first note');"); sleep 4
begin mesh_insert
printf '$ sqlite3 ./node.db "insert into notes values('"'"'n1'"'"','"'"'first note'"'"');"   # on puck\n' >> "$CUR"
printf '$ sqlite3 ./node.db "select * from notes"   # on rzr\n' >> "$CUR"
(cd rzr && sqlite3 ./node.db "select * from notes") >> "$CUR"
printf '# rzr, output so far\n' >> "$CUR"; cat rzr/out.log >> "$CUR"

(cd puck && sqlite3 ./node.db "delete from notes where id='n1'"); sleep 4
begin mesh_delete
printf '$ sqlite3 ./node.db "delete from notes where id='"'"'n1'"'"'"   # on puck\n' >> "$CUR"
printf '$ sqlite3 ./node.db "select count(*) from notes"   # on rzr\n' >> "$CUR"
(cd rzr && sqlite3 ./node.db "select count(*) from notes") >> "$CUR"
printf '# rzr, output so far\n' >> "$CUR"; cat rzr/out.log >> "$CUR"

(cd puck && sqlite3 ./node.db "insert into notes values('n1','back again');"); sleep 4
begin mesh_dropped
printf '$ sqlite3 ./node.db "insert into notes values('"'"'n1'"'"','"'"'back again'"'"');"   # on puck, after the delete above\n' >> "$CUR"
printf '$ sqlite3 ./node.db "select count(*) from notes"   # on rzr\n' >> "$CUR"
(cd rzr && sqlite3 ./node.db "select count(*) from notes") >> "$CUR"
printf '# rzr, output so far\n' >> "$CUR"; cat rzr/out.log >> "$CUR"
MHASH=$(grep -o 'change [0-9a-f]\{64\}' rzr/out.log | head -1 | cut -d' ' -f2)

(cd puck && sqlite3 ./node.db "insert into notes values('big', replace(hex(zeroblob(15000)),'0','x'));"); sleep 15
begin mesh_parts
printf '$ sqlite3 ./node.db "insert into notes values('"'"'big'"'"', <30,000 characters>);"   # on puck\n' >> "$CUR"
printf '$ sqlite3 ./node.db "select id, length(body) from notes where id='"'"'big'"'"'"   # on rzr\n' >> "$CUR"
(cd rzr && sqlite3 ./node.db "select id, length(body) from notes where id='big'") >> "$CUR"
printf '# rzr, last line of output\n' >> "$CUR"; tail -1 rzr/out.log >> "$CUR"

kill "$RZR" 2>/dev/null; wait "$RZR" 2>/dev/null
rm -f rzr/out.log
(cd rzr && PATH="$SCENE/rzr/shim:$PATH" XDG_CONFIG_HOME="$SCENE/rzr/config" HOME="$SCENE/rzr" \
  smugglr mesh ./node.db --key-file ../mesh.key --replay "$MHASH" > replay.out 2>&1; echo $? > replay.rc)
begin mesh_replay
printf '$ smugglr mesh ./node.db --key-file ../mesh.key --replay %s   # on rzr\n' "$MHASH" >> "$CUR"; cat rzr/replay.out >> "$CUR"
printf '$ echo $?\n%s\n' "$(cat rzr/replay.rc)" >> "$CUR"
printf '$ sqlite3 ./node.db "select * from notes"   # on rzr\n' >> "$CUR"
(cd rzr && sqlite3 ./node.db "select * from notes where id='n1'") >> "$CUR"

sleep 5
RZR=$(start rzr away.log); sleep 4
begin mesh_away
printf '$ smugglr mesh ./node.db --key-file ../mesh.key   # on rzr, restarted after being stopped longer than its graveyard (3 seconds); the scratch directory is shown as .\n' >> "$CUR"
sed -e "s#$SCENE/rzr#.#g" -e "s#$SCENE#.#g" rzr/away.log >> "$CUR"
kill "$PUCK" "$RZR" 2>/dev/null; wait 2>/dev/null
echo "captured: $(ls "$OUT" | wc -l) blocks"
