#!/bin/bash
# sheet.sh <out.png> <prefix> <id...>  — 2-column contact sheet of preview stills
o=$1; p=$2; shift 2; n=$#; ins=(); fl=""; st=""; lay=""
for ((i=0;i<n;i++)); do f=${!i+3}; done
i=0; for f in "$@"; do ins+=(-i "out/preview/${p}-${f}.png"); fl+="[$i]scale=960:540[v$i];"; st+="[v$i]"; x=$(( (i%2)*960 )); y=$(( (i/2)*540 )); lay+="${x}_${y}|"; i=$((i+1)); done
ffmpeg -v error -y "${ins[@]}" -filter_complex "${fl}${st}xstack=inputs=${n}:layout=${lay%|}" "$o"
