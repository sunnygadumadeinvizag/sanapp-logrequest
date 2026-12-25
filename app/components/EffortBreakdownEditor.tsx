"use client";

import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import {
  DAY_TYPE_LABELS,
  LOCATION_LABELS,
  TIMING_LABELS,
  type DayTypeKey,
  type EffortBreakdown,
  type LocationKey,
  type TimingKey,
} from "@/lib/effort-breakdown";

function fmtMin(m: number): string {
  if (!m) return "0m";
  const h = Math.floor(m / 60);
  const r = m % 60;
  if (h && r) return `${h}h ${r}m`;
  if (h) return `${h}h`;
  return `${r}m`;
}

function toggleOption<K extends string>(
  current: Partial<Record<K, number>>,
  key: K,
  checked: boolean,
  total: number
): Partial<Record<K, number>> {
  const next: Partial<Record<K, number>> = { ...current };
  const activeKeys = (Object.keys(next) as K[]).filter((k) => (next[k] ?? 0) > 0 || k === key);

  if (checked) {
    const keys = [...new Set([...(Object.keys(next) as K[]).filter((k) => next[k] !== undefined), key])];
    if (keys.length === 1) {
      return { [key]: Math.max(1, total) } as Partial<Record<K, number>>;
    }
    const base = Math.floor(total / keys.length);
    const rem = total - base * keys.length;
    const out: Partial<Record<K, number>> = {};
    keys.forEach((k, idx) => {
      out[k] = Math.max(0, base + (idx === 0 ? rem : 0));
    });
    return out;
  }

  // Never allow unchecking the last remaining option in a level
  const remaining = activeKeys.filter((k) => k !== key && next[k] !== undefined);
  if (remaining.length === 0) return current;
  delete next[key];
  if (remaining.length === 1) {
    return { [remaining[0]]: Math.max(1, total) } as Partial<Record<K, number>>;
  }
  const remSum = remaining.reduce((s, k) => s + (next[k] ?? 0), 0);
  const diff = total - remSum;
  if (diff !== 0) {
    next[remaining[0]] = Math.max(0, (next[remaining[0]] ?? 0) + diff);
  }
  return next;
}

function LevelRow<K extends string>({
  title,
  hint,
  options,
  values,
  total,
  onChange,
}: {
  title: string;
  hint?: string;
  options: { key: K; label: string }[];
  values: Partial<Record<K, number>>;
  total: number;
  onChange: (next: Partial<Record<K, number>>) => void;
}) {
  const checkedKeys = options.map((o) => o.key).filter((k) => values[k] !== undefined);
  const showSplits = checkedKeys.length > 1;
  const sum = checkedKeys.reduce((s, k) => s + (Number(values[k]) || 0), 0);
  const valid = sum === total;

  return (
    <div className="space-y-1.5 border-t pt-2.5 first:border-t-0 first:pt-0">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <span className="text-xs font-semibold">{title}</span>
          {hint && <span className="ml-1.5 text-[10px] text-muted-foreground">{hint}</span>}
        </div>
        {showSplits && (
          <Badge
            variant={valid ? "secondary" : "destructive"}
            className="px-1.5 py-0 text-[10px] font-medium"
          >
            Split: {fmtMin(sum)} / {fmtMin(total)}
          </Badge>
        )}
      </div>

      <div className="flex flex-wrap gap-x-4 gap-y-2">
        {options.map((opt) => {
          const isChecked = values[opt.key] !== undefined;
          return (
            <div key={opt.key} className="flex items-center gap-1.5">
              <label className="flex cursor-pointer items-center gap-1.5 text-xs">
                <Checkbox
                  checked={isChecked}
                  onCheckedChange={(v) => onChange(toggleOption(values, opt.key, v === true, total))}
                />
                <span>{opt.label}</span>
              </label>
              {showSplits && isChecked && (
                <div className="flex items-center gap-1">
                  <Input
                    type="number"
                    min={0}
                    max={total}
                    value={values[opt.key] ?? 0}
                    onChange={(e) => {
                      const num = Math.max(0, Math.min(total, Number(e.target.value) || 0));
                      onChange({ ...values, [opt.key]: num });
                    }}
                    className="h-6 w-14 px-1.5 text-xs"
                  />
                  <span className="text-[10px] text-muted-foreground">m</span>
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}

export function EffortBreakdownEditor({
  value,
  totalMinutes,
  onChange,
}: {
  value: EffortBreakdown;
  totalMinutes: number;
  onChange: (next: EffortBreakdown) => void;
}) {
  const safeTotal = Math.max(0, Math.round(totalMinutes || 0));

  return (
    <div className="space-y-2.5 rounded-lg border bg-muted/10 p-3">
      <div className="flex items-center justify-between">
        <p className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
          Work Classification (3 Levels)
        </p>
        <span className="text-[10px] text-muted-foreground">
          Check multiple in a level to split minutes
        </span>
      </div>

      <LevelRow<DayTypeKey>
        title="1. Day Type"
        options={[
          { key: "workingDay", label: DAY_TYPE_LABELS.workingDay },
          { key: "onLeave", label: DAY_TYPE_LABELS.onLeave },
          { key: "onHoliday", label: DAY_TYPE_LABELS.onHoliday },
        ]}
        values={value.dayType}
        total={safeTotal}
        onChange={(dayType) => onChange({ ...value, dayType })}
      />

      <LevelRow<LocationKey>
        title="2. Location"
        options={[
          { key: "office", label: LOCATION_LABELS.office },
          { key: "home", label: LOCATION_LABELS.home },
          { key: "away", label: LOCATION_LABELS.away },
        ]}
        values={value.location}
        total={safeTotal}
        onChange={(location) => onChange({ ...value, location })}
      />

      <LevelRow<TimingKey>
        title="3. Timing"
        hint="(auto-calculated from 09:00–17:30 IST)"
        options={[
          { key: "officeHours", label: TIMING_LABELS.officeHours },
          { key: "beyondHours", label: TIMING_LABELS.beyondHours },
        ]}
        values={value.timing}
        total={safeTotal}
        onChange={(timing) => onChange({ ...value, timing })}
      />
    </div>
  );
}
