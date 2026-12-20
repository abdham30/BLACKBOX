"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import {
  Activity, ArrowDownRight, ArrowRight, ArrowUpRight, BadgeCheck, Box, Check, ChevronDown, CircleAlert,
  Database, FlaskConical, GitBranch, ListFilter, Search, Timer, X,
} from "lucide-react";
import { agentIds, agents, metrics, type AgentId, type Benchmark, type Execution, type Experience, type Snapshot, type Step } from "../lib/contracts";
import { actions, getScenario, type Environment } from "../lib/simulator";
import { agentIcons } from "./network";

export function time(value: string) {
  return new Intl.DateTimeFormat("en-GB", { timeZone: "UTC", hour: "2-digit", minute: "2-digit", second: "2-digit" }).format(new Date(value));
}

export function stamp(value: string) {
  return new Intl.DateTimeFormat("en-GB", { timeZone: "UTC", month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" }).format(new Date(value)) + " UTC";
}

export function AgentTag({ id }: { id: AgentId }) {
  const Icon = agentIcons[id];
  return <span className={`agent-tag ${id}`}><Icon size={12} />{agents[id].name}</span>;
}

export function Outcome({ status }: { status: Execution["status"] }) {
  return <span className={`outcome ${status}`}>{status === "success" ? <Check size={12} /> : <CircleAlert size={12} />}{status === "success" ? "Recovered" : status === "failure" ? "Failed" : "Interrupted"}</span>;
}

export function Empty({ icon, title, children }: { icon: ReactNode; title: string; children?: ReactNode }) {
  return <div className="empty-state"><span className="empty-icon">{icon}</span><strong>{title}</strong>{children && <p>{children}</p>}</div>;
}

export function MemoryCard({ item, open, compact }: { item: Experience; open: () => void; compact?: boolean }) {
  return <button className={`memory-card ${compact ? "compact-memory" : ""}`} onClick={open}>
    <span className="memory-line"><AgentTag id={item.sourceAgentId}/><Outcome status={item.outcomeStatus}/></span>
    <strong>{item.incident}</strong>
    {!compact && <span className="memory-problem">{item.problemDescription}</span>}
    <span className="memory-lesson">{item.extractedLesson}</span>
    {!compact && <span className="memory-problem">Action · {actions[item.actionTaken]}</span>}
    <span className="memory-line memory-foot"><span><BadgeCheck size={13} /> {item.verificationStatus === "verified" ? "Verified simulation" : "Unverified"}</span><ArrowUpRight size={14} /></span>
    {!compact && <span className="memory-id">{item.id} · {stamp(item.createdAt)}</span>}
  </button>;
}

export function Vault({ items, onMemory }: { items: Experience[]; onMemory: (item: Experience) => void }) {
  const [query, setQuery] = useState("");
  const [agent, setAgent] = useState("");
  const [outcome, setOutcome] = useState("");
  const [verification, setVerification] = useState("");
  const words = query.trim().toLowerCase().split(/\s+/);
  const matches = items.filter((item) => {
    const searchable = [item.id, item.incident, item.extractedLesson, item.problemDescription, item.domain, actions[item.actionTaken], agents[item.sourceAgentId].name].join(" ").toLowerCase();
    return words.every((word) => searchable.includes(word)) && (!agent || agent === item.sourceAgentId) &&
      (!outcome || outcome === item.outcomeStatus) && (!verification || verification === item.verificationStatus);
  });
  return <section className="panel vault-panel">
    <div className="panel-head"><span className="panel-title"><Database size={17} /> Experience registry</span><span className="chip">{matches.length} RECORDS</span></div>
    <div className="filter-bar">
      <label className="search-field"><Search size={16}/><input aria-label="Search experiences" placeholder="Search incidents, lessons, or IDs" value={query} onChange={(event) => setQuery(event.target.value)} /></label>
      <label><span className="sr-only">Source agent</span><select value={agent} onChange={(event) => setAgent(event.target.value)}><option value="">All agents</option>{agentIds.map((id) => <option key={id} value={id}>{agents[id].name}</option>)}</select></label>
      <label><span className="sr-only">Outcome</span><select value={outcome} onChange={(event) => setOutcome(event.target.value)}><option value="">All outcomes</option><option value="success">Success</option><option value="failure">Failure</option></select></label>
      <label><span className="sr-only">Verification</span><select value={verification} onChange={(event) => setVerification(event.target.value)}><option value="">All verification states</option><option value="verified">Verified</option><option value="unverified">Unverified</option></select></label>
    </div>
    {matches.length ? <div className="vault-grid">{matches.map((item) => <MemoryCard key={item.id} item={item} open={() => onMemory(item)} />)}</div>
      : <Empty icon={<ListFilter size={23}/>} title={items.length ? "No matching experiences" : "No experiences in the vault"}>{items.length ? "Try a different search or filter." : "Run an experiment or a memory-enabled incident to retain a verified experience."}</Empty>}
  </section>;
}

export function EnvironmentSummary({ env }: { env: Environment }) {
  return <dl className="environment">
    <div><dt>Service</dt><dd>{env.service}</dd></div><div><dt>Database</dt><dd>{env.database}</dd></div><div><dt>Version</dt><dd>{env.version}</dd></div>
    <div><dt>Connections</dt><dd>{env.connections} / {env.connectionLimit}</dd></div><div><dt>P95 latency</dt><dd>{env.latencyMs} ms</dd></div><div><dt>Error rate</dt><dd>{env.errorRate}%</dd></div>
    <div><dt>Worker memory</dt><dd>{env.memoryPct}%</dd></div><div><dt>Request queue</dt><dd>{env.queueDepth}</dd></div><div><dt>Throughput</dt><dd>{env.requestsPerSecond} req/s</dd></div>
    <div className="span-all"><dt>Dependencies</dt><dd>{env.dependencies.join(" · ")}</dd></div>
  </dl>;
}

export function Timeline({ steps, run, onMemory }: { steps: Step[]; run?: Execution; onMemory: (item: Experience) => void }) {
  return <div className="timeline">
    {run?.retrieved.length ? <div className="retrieved-list"><h3>Retrieved experiences</h3>{run.retrieved.map(({ experience, relevance, rank }) =>
      <button key={experience.id} className="retrieved-item" onClick={() => onMemory(experience)}>
        <AgentTag id={experience.sourceAgentId}/><span><strong>{experience.incident}</strong><small>{experience.extractedLesson}</small><small>{relevance} · rank {rank} · verified simulation</small></span><ArrowUpRight size={15} />
      </button>)}</div> : null}
    {steps.map((step, index) => <details className="timeline-step" key={index} open={index === steps.length - 1}>
      <summary><span className={`step-marker ${step.status}`}>{String(index + 1).padStart(2, "0")}</span><strong>{actions[step.action]}</strong><span className={`status-text ${step.status}`}>{step.status}</span><ChevronDown size={15}/></summary>
      <div className="step-body">
        <div><h4>Decision justification</h4><p>{step.justification}</p></div>
        <div><h4>Simulator evidence</h4><p>{step.evidence}</p></div>
        <div className="delta-grid">
          <div><small>P95 latency</small><b>{step.before.latencyMs} → {step.after.latencyMs} ms</b></div>
          <div><small>Error rate</small><b>{step.before.errorRate}% → {step.after.errorRate}%</b></div>
          <div><small>DB connections</small><b>{step.before.connections} → {step.after.connections}</b></div>
        </div>
        {step.memoryIds.length > 0 && <div className="used-memories"><span>Evidence used</span>{step.memoryIds.map((id) => {
          const item = run?.retrieved.find((entry) => entry.experience.id === id)?.experience;
          return item ? <button className="text-button" key={id} onClick={() => onMemory(item)}>{agents[item.sourceAgentId].name} <ArrowUpRight size={12}/></button> : <span key={id} className="mono">{id.slice(0, 8)}</span>;
        })}</div>}
      </div>
    </details>)}
  </div>;
}

export function BenchmarkView({ report, data, selection, setSelection, onExecution, onMemory, compact }: {
  report?: Benchmark; data: Snapshot; selection: number; setSelection: (index: number) => void;
  onExecution: (run: Execution) => void; onMemory: (item: Experience) => void; compact?: boolean;
}) {
  if (!report) return <Empty icon={<FlaskConical size={23}/>} title="Awaiting a comparison">Run the experiment to compare equivalent tasks with shared memory on and off.</Empty>;
  const index = new Map(data.executions.map((run) => [run.id, run]));
  const first = report.pairs.map((pair) => index.get(pair.baselineId)).filter((run) => run !== undefined);
  const second = report.pairs.map((pair) => index.get(pair.collectiveId)).filter((run) => run !== undefined);
  const seed = data.experiences.find((item) => item.id === report.seedId);
  const runs = [first[selection] ?? first[0], second[selection] ?? second[0]];
  const totals = [metrics(first), metrics(second)];
  const number = (value: number) => Number(value.toFixed(2)).toString();
  const rows = [
    { label: "Success rate", values: totals.map((item) => item.successRate), suffix: "%", max: 100 },
    { label: "Average actions", values: totals.map((item) => item.actions) },
    { label: "Failed actions", values: totals.map((item) => item.failed) },
    { label: "Recovery steps", values: totals.map((item) => item.recoverySteps) },
    { label: "Average execution time", values: totals.map((item) => item.elapsed), suffix: " ms" },
    { label: "Memories retrieved", values: totals.map((item) => item.retrieved) },
    { label: "External decision calls", values: totals.map((item) => item.calls) },
  ];
  return <div className={`comparison ${compact ? "compact-comparison" : ""}`}>
    <div className="comparison-meta"><span className="mono"><Timer size={13}/> DETERMINISTIC POLICY · {first.length} {first.length === 1 ? "PAIRED INCIDENT" : "PAIRED INCIDENTS"}</span>
      {report.pairs.length > 1 && <select aria-label="Comparison incident" value={selection} onChange={(event) => setSelection(Number(event.target.value))}>{first.map((run, i) => <option value={i} key={run.id}>{getScenario(run.scenarioId).title}</option>)}</select>}</div>
    {seed && <div className="provenance-rail"><AgentTag id={seed.sourceAgentId}/><ArrowRight size={15}/><button className="text-button" onClick={() => onMemory(seed)}><Box size={14}/> {seed.backend} <ArrowUpRight size={12}/></button><ArrowRight size={15}/><AgentTag id="nexus"/><span>{runs[1]?.retrieved.some(({ experience }) => experience.id === seed.id) ? "Experience retrieved" : "No match returned"}</span></div>}
    <div className="compare-grid">
      {runs.map((run, side) => run && <div key={run.id} className={`compare-side ${side ? "collective" : "baseline"}`}>
        <div className="compare-side-title"><span>{side ? <GitBranch size={15}/> : <Activity size={15}/>} {side ? "COLLECTIVE INTELLIGENCE" : "ISOLATED INTELLIGENCE"}</span><Outcome status={run.status}/></div>
        <strong>{getScenario(run.scenarioId).title}</strong>
        <p>{getScenario(run.scenarioId).symptoms[0]} · {run.initial.latencyMs} ms initial P95</p>
        <ol>{run.steps.map((step) => <li key={step.action}><span className={`step-dot ${step.status}`}/>{actions[step.action]}{step.memoryIds.length > 0 && <span className="used-label">MEMORY USED</span>}</li>)}</ol>
        <button className="text-button" onClick={() => onExecution(run)}>Inspect execution <ArrowDownRight size={14}/></button>
      </div>)}
    </div>
    <div className="metrics-chart" aria-label="Recorded benchmark measurements">
      {rows.map(({ label, values, suffix = "", max }) => <div className="chart-row" key={label}><span>{label}</span><div className="bars">{values.map((value, side) =>
        <div className={`bar-line bar-${side}`} key={side}><span className="bar-track"><i style={{ width: `${value / (max ?? Math.max(...values, 1)) * 100}%` }}/></span><b title={side ? "Collective intelligence" : "Isolated intelligence"}>{number(value)}{suffix}</b></div>
      )}</div></div>)}
    </div>
    <p className="chart-note">Measurements cover recall, decisions and simulator actions. Interface pacing is excluded.</p>
  </div>;
}

export function Drawer({ title, children, close }: { title: string; children: ReactNode; close: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const element = ref.current;
    element?.showModal();
    return () => { element?.close(); };
  }, []);
  return <dialog ref={ref} className="drawer" aria-labelledby="drawer-title" onCancel={close} onClick={(event) => { if (event.target === event.currentTarget) close(); }}>
    <div className="drawer-content">
      <div className="drawer-head"><h2 id="drawer-title">{title}</h2><button className="icon-button" onClick={close} aria-label="Close details"><X size={20}/></button></div>
      <div className="drawer-body">{children}</div>
    </div>
  </dialog>;
}
