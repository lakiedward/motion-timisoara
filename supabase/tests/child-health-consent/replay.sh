#!/bin/sh
set -eu
database="$1"
stop="$2"
cd /tmp/migrations
sed -i 's/\r*$/\r/' 00072_competition_registrations.sql 00073_competition_podium.sql
psql -X -q -U supabase_admin -d "$database" -v ON_ERROR_STOP=1 -f /tmp/bootstrap.sql > /tmp/replay.log 2>&1
count=0
for file in 0*.sql; do
    if [ "${file%%_*}" = "$stop" ]; then break; fi
    if ! psql -X -q -U supabase_admin -d "$database" -v ON_ERROR_STOP=1 -f "$file" >> /tmp/replay.log 2>&1; then
        echo "Migration $file failed:"
        tail -n 8 /tmp/replay.log
        exit 1
    fi
    count=$((count + 1))
done
echo "Replayed $count migrations before $stop."
