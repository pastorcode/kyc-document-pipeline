#!/usr/bin/env bash
# Runs one individual and one business case through a running pipeline.
set -euo pipefail
BASE=${1:-http://localhost:3000}; KEY=${OPERATOR_API_KEY:-change-me}
H=(-H "x-api-key: $KEY" -H "x-operator-id: demo.officer" -H 'content-type: application/json')
doc() { python3 -c 'import json,sys;print(json.dumps({"docType":sys.argv[1],"mimeType":"text/plain","content":open(sys.argv[2]).read()}))' "$1" "$2"; }
id=$(curl -s "${H[@]}" -X POST "$BASE/cases" -d '{"type":"individual","fullName":"Amaka Grace Obi","dateOfBirth":"1990-04-12","address":"14 Allen Avenue, Ikeja, Lagos"}' | python3 -c 'import json,sys;print(json.load(sys.stdin)["id"])')
curl -s "${H[@]}" -X POST "$BASE/cases/$id/documents" -d "$(doc national_id samples/clean-individual.national_id.txt)" > /dev/null
curl -s "${H[@]}" -X POST "$BASE/cases/$id/documents" -d "$(doc utility_bill samples/clean-individual.utility_bill.txt)" | python3 -c 'import json,sys;d=json.load(sys.stdin)["case"];print("individual:",d["status"])'
id=$(curl -s "${H[@]}" -X POST "$BASE/cases" -d '{"type":"individual","fullName":"Bayo Ade","address":"2 Herbert Macaulay Way, Yaba, Lagos"}' | python3 -c 'import json,sys;print(json.load(sys.stdin)["id"])')
curl -s "${H[@]}" -X POST "$BASE/cases/$id/documents" -d "$(doc national_id samples/expired-id.national_id.txt)" > /dev/null
curl -s "${H[@]}" -X POST "$BASE/cases/$id/documents" -d "$(doc utility_bill samples/expired-id.utility_bill.txt)" | python3 -c 'import json,sys;d=json.load(sys.stdin)["case"];print("expired id:",d["status"])'
echo "Review queue: $BASE/console"
