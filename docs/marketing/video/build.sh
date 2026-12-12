#!/bin/bash
# build.sh <cut> <lang>  — renders with 3 parallel workers, joins the parts, then mixes the audio.
set -e; cd "$(dirname "$0")"; c=$1; l=$2; n=3
for ((i=0;i<n;i++)); do PART=$i/$n node render.js $l $c & done; wait
rm -f out/$c-$l-parts.txt; for ((i=0;i<n;i++)); do echo "file '$c-$l-part$i.mp4'" >> out/$c-$l-parts.txt; done
ffmpeg -v error -y -f concat -safe 0 -i out/$c-$l-parts.txt -c copy out/$c-$l-silent.mp4
rm out/$c-$l-part*.mp4 out/$c-$l-parts.txt
python3 mix.py $c $l
