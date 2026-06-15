"use client";

import { useState } from "react";

// ---------------------------------------------------------------------------
// Icons
// ---------------------------------------------------------------------------

function ChevronIcon({ expanded }: { readonly expanded: boolean }) {
  return (
    <svg
      className={`h-3 w-3 shrink-0 transition-transform ${expanded ? "rotate-90" : ""}`}
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      viewBox="0 0 24 24"
      aria-hidden="true"
    >
      <path strokeLinecap="round" strokeLinejoin="round" d="M9 5l7 7-7 7" />
    </svg>
  );
}

// ---------------------------------------------------------------------------
// Leaf values
// ---------------------------------------------------------------------------

interface LeafProps {
  readonly name?: string;
  readonly display: string;
  readonly valueClassName: string;
}

function Leaf({ name, display, valueClassName }: LeafProps) {
  return (
    <div className="flex gap-1 py-0.5 pl-4">
      {name !== undefined && <span className="shrink-0 text-zinc-500 dark:text-zinc-400">{name}:</span>}
      <span className={`break-all ${valueClassName}`}>{display}</span>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Container (object / array) nodes
// ---------------------------------------------------------------------------

interface ContainerNodeProps {
  readonly name?: string;
  readonly entries: ReadonlyArray<readonly [string, unknown]>;
  readonly isArray: boolean;
  readonly depth: number;
}

function ContainerNode({ name, entries, isArray, depth }: ContainerNodeProps) {
  const [expanded, setExpanded] = useState(depth < 1);

  const bracketOpen = isArray ? "[" : "{";
  const bracketClose = isArray ? "]" : "}";

  if (entries.length === 0) {
    return <Leaf name={name} display={`${bracketOpen}${bracketClose}`} valueClassName="text-zinc-400" />;
  }

  return (
    <div>
      <button
        type="button"
        onClick={() => setExpanded((prev) => !prev)}
        aria-expanded={expanded}
        className="flex items-center gap-1 py-0.5 text-left text-zinc-600 hover:text-zinc-900 dark:text-zinc-300 dark:hover:text-zinc-100"
      >
        <ChevronIcon expanded={expanded} />
        {name !== undefined && <span className="text-zinc-500 dark:text-zinc-400">{name}:</span>}
        <span className="text-zinc-400 dark:text-zinc-500">
          {bracketOpen}
          {!expanded && ` ${entries.length} ${isArray ? "items" : "keys"} ${bracketClose}`}
        </span>
      </button>

      {expanded && (
        <div className="ml-3 border-l border-zinc-200 pl-2 dark:border-zinc-800">
          {entries.map(([key, value]) => (
            <JsonNode key={key} name={isArray ? undefined : key} value={value} depth={depth + 1} />
          ))}
          <div className="py-0.5 text-zinc-400 dark:text-zinc-500">{bracketClose}</div>
        </div>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// JsonNode
// ---------------------------------------------------------------------------

interface JsonNodeProps {
  readonly value: unknown;
  readonly name?: string;
  readonly depth: number;
}

function JsonNode({ value, name, depth }: JsonNodeProps) {
  if (value === null || value === undefined) {
    return <Leaf name={name} display="null" valueClassName="text-zinc-400" />;
  }

  if (typeof value === "string") {
    return <Leaf name={name} display={JSON.stringify(value)} valueClassName="text-emerald-600 dark:text-emerald-400" />;
  }

  if (typeof value === "number") {
    return <Leaf name={name} display={String(value)} valueClassName="text-blue-600 dark:text-blue-400" />;
  }

  if (typeof value === "boolean") {
    return <Leaf name={name} display={String(value)} valueClassName="text-purple-600 dark:text-purple-400" />;
  }

  const isArray = Array.isArray(value);
  const entries: ReadonlyArray<readonly [string, unknown]> = isArray
    ? value.map((item, index) => [String(index), item] as const)
    : Object.entries(value as Record<string, unknown>);

  return <ContainerNode name={name} entries={entries} isArray={isArray} depth={depth} />;
}

// ---------------------------------------------------------------------------
// JsonTree
// ---------------------------------------------------------------------------

interface JsonTreeProps {
  readonly data: unknown;
}

/**
 * Collapsible pretty-printed JSON viewer. Top-level keys are expanded by
 * default; deeper nodes start collapsed so very large payloads (500KB+)
 * render an initial tree of bounded size rather than every leaf at once.
 */
export function JsonTree({ data }: JsonTreeProps) {
  return (
    <div className="font-mono text-xs leading-relaxed">
      <JsonNode value={data} depth={0} />
    </div>
  );
}

export default JsonTree;