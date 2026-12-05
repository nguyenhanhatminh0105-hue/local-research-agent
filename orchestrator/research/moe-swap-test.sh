#!/bin/bash
# Unattended MoE comparison (the user approved swapping the loaded model, 2026-12-04):
#   1. baseline: replay the fan run's steps through the loaded qwen3.5-27b
#   2. wait for the qwen3.6-35b-a3b download (resuming it every 30 min; Hugging Face rate-limits
#      this connection), at most MAX_WAIT_H hours
#   3. wait until LM Studio has been idle for 10 minutes (no search running in the panel)
#   4. swap in the MoE, replay the same steps, then put the 27B back exactly as it was
# Usage: bash research/moe-swap-test.sh   (from the orchestrator folder; writes to the run folder)

L="$USERPROFILE/.lmstudio/bin/lms.exe"
D="$USERPROFILE/.lmstudio/models/lmstudio-community/Qwen3.6-35B-A3B-GGUF"
RUN="research/runs/2026-12-04-lianli-fans"
LOG="$RUN/moe-swap.log"
MAX_WAIT_H=8
say() { echo "$(date +%T) $*" | tee -a "$LOG"; }

# Keep the PC awake while this runs (no power setting is changed): a PowerShell helper holds the
# request for as long as the flag file exists, and the flag is removed when this script ends.
FLAG="$RUN/moe-swap.running"; touch "$FLAG"
FLAGW=$(cygpath -w "$PWD/$FLAG")
powershell.exe -NoProfile -Command "Add-Type -Namespace W -Name P -MemberDefinition '[DllImport(\"kernel32.dll\")] public static extern uint SetThreadExecutionState(uint f);'; [W.P]::SetThreadExecutionState([uint32]2147483649) | Out-Null; while (Test-Path -LiteralPath '$FLAGW') { Start-Sleep -Seconds 30 }" &
trap 'rm -f "$FLAG"' EXIT

say "1. baseline replay on qwen/qwen3.5-27b"
node research/moe-ab.mjs "$RUN/raw.jsonl" --model qwen/qwen3.5-27b --sample 40 --out "$RUN/ab-qwen3.5-27b.json" > "$RUN/ab-qwen3.5-27b.txt" 2>&1
tail -14 "$RUN/ab-qwen3.5-27b.txt" >> "$LOG"

say "2. waiting for the MoE download"
start=$(date +%s); last_get=0
until ls "$D"/*Q4_K_M.gguf >/dev/null 2>&1; do
  now=$(date +%s)
  if (( now - start > MAX_WAIT_H * 3600 )); then say "gave up waiting: $(du -sh "$D" | cut -f1) downloaded"; exit 1; fi
  if (( now - last_get > 1800 )); then timeout 120 "$L" get qwen/qwen3.6-35b-a3b -y > /dev/null 2>&1; last_get=$now; say "resumed download: $(du -sh "$D" | cut -f1)"; fi
  sleep 60
done
say "download complete"

say "3. waiting for 10 idle minutes"
idle=0
while (( idle < 10 )); do
  if "$L" ps 2>/dev/null | grep -q " IDLE "; then idle=$((idle + 1)); else idle=0; fi
  sleep 60
done

say "4. swapping in qwen/qwen3.6-35b-a3b"
"$L" unload --all 2>&1 | tail -1 >> "$LOG"
# grep the whole output: "loaded successfully" is not in the last two lines (on 2026-12-04 that
# mistake loaded a second copy at 90% GPU, and both copies competed for memory)
if ! "$L" load qwen/qwen3.6-35b-a3b --context-length 32768 --parallel 1 --gpu max 2>&1 | tr -d "" | tee -a "$LOG" | grep -q "loaded successfully"; then
  "$L" unload --all > /dev/null 2>&1
  say "full GPU load failed; trying 90% on the GPU"
  "$L" load qwen/qwen3.6-35b-a3b --context-length 32768 --parallel 1 --gpu 0.9 2>&1 | tail -2 >> "$LOG"
fi
"$L" ps 2>&1 | tail -2 >> "$LOG"
node research/moe-ab.mjs "$RUN/raw.jsonl" --model qwen/qwen3.6-35b-a3b --sample 40 --out "$RUN/ab-qwen3.6-35b-a3b.json" > "$RUN/ab-qwen3.6-35b-a3b.txt" 2>&1
tail -14 "$RUN/ab-qwen3.6-35b-a3b.txt" >> "$LOG"

say "5. restoring qwen/qwen3.5-27b (65536 context, parallel 4)"
"$L" unload --all 2>&1 | tail -1 >> "$LOG"
"$L" load qwen/qwen3.5-27b --context-length 65536 --parallel 4 --gpu max 2>&1 | tail -2 >> "$LOG"
"$L" ps 2>&1 | tail -2 >> "$LOG"
say "done"
