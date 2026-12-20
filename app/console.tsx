"use client";

import { useRef, useState } from "react";
import {
  Activity as Pulse, ArrowRight, ArrowUpRight, AudioLines, BadgeCheck, Box, Check, ChevronRight, CircleAlert,
  Command, Database, FlaskConical, GitBranch, History, LayoutGrid, Maximize, Minimize, Play, Radio, RotateCcw, ScanLine, SquareTerminal,
  Workflow, X, Zap,
} from "lucide-react";
import { agentIds, agents, type Activity, type AgentId, type Execution, type Experience, type Snapshot, type Step, type WireMessage } from "../lib/contracts";
import { actions, getScenario, scenarios } from "../lib/simulator";
import { matchScenario } from "../lib/scenario-match";
import { Network, agentIcons } from "./network";
import { AgentTag, BenchmarkView, Drawer, Empty, EnvironmentSummary, MemoryCard, Outcome, Timeline, Vault, stamp, time } from "./views";

const navigation = [
  { id: "command", label: "Command Center", icon: LayoutGrid },
  { id: "arena", label: "Agent Arena", icon: SquareTerminal },
  { id: "vault", label: "Memory Vault", icon: Database },
  { id: "benchmark", label: "Benchmark Arena", icon: FlaskConical },
] as const;
type View = (typeof navigation)[number]["id"];
type Detail = { type: "agent"; id: AgentId } | { type: "memory" | "execution"; id: string } | { type: "reset"; id: "demo" | "benchmark" };
const stages = ["First contact", "Memory formation", "Cross-agent learning", "Learning comparison"];
const eventIcons = { task: SquareTerminal, search: ScanLine, recall: GitBranch, decision: Command, action: Pulse, verify: BadgeCheck, lesson: AudioLines, retain: Database, system: Radio };

export function Console({ initial, loadError }: { initial: Snapshot; loadError: string }) {
  const [data, setData] = useState(initial);
  const [view, setView] = useState<View>("command");
  const [presentation, setPresentation] = useState(false);
  const [detail, setDetail] = useState<Detail>();
  const [busy, setBusy] = useState("");
  const [stage, setStage] = useState(0);
  const [transfer, setTransfer] = useState<Activity>();
  const [active, setActive] = useState<AgentId>();
  const [alert, setAlert] = useState(loadError);
  const [notice, setNotice] = useState("");
  const [local, setLocal] = useState(false);
  const [agent, setAgent] = useState<AgentId>("atlas");
  const [scenarioId, setScenarioId] = useState("pool-exhaustion");
  const [memory, setMemory] = useState(true);
  const [incidentDescription, setIncidentDescription] = useState("");
  const [matchNotice, setMatchNotice] = useState("");
  const [arenaRun, setArenaRun] = useState("");
  const [liveSteps, setLiveSteps] = useState<Step[]>([]);
  const [benchmarkId, setBenchmarkId] = useState("");
  const [pair, setPair] = useState(0);
  const locked = useRef(false);
  const transferTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const scenario = getScenario(scenarioId);
  const run = data.executions.find((item) => item.id === arenaRun);
  const report = data.benchmarks.find((item) => item.id === benchmarkId) ?? data.benchmarks[0];
  const demoReport = data.benchmarks.find((item) => item.source === "experiment");
  const displayedMode = local ? "LOCAL DEMO" : data.health.mode;
  const go = (route: View) => {
    if (route !== "command") setPresentation(false);
    setView(route);
    window.scrollTo({ top: 0, behavior: "instant" });
  };
  const openMemory = (item: Experience) => setDetail({ type: "memory", id: item.id });
  const openExecution = (item: Execution) => setDetail({ type: "execution", id: item.id });
  const openAgent = (id: AgentId) => setDetail({ type: "agent", id });
  const chosenMemory = detail?.type === "memory" ? data.experiences.find((item) => item.id === detail.id) : undefined;
  const chosenRun = detail?.type === "execution" ? data.executions.find((item) => item.id === detail.id) : undefined;

  async function operate(operation: string, options: Record<string, unknown> = {}, forceLocal = local) {
    if (locked.current) return;
    locked.current = true;
    setBusy(operation);
    setAlert("");
    setNotice("");
    if (operation === "experiment" || operation === "demo/reset") setStage(0);
    if (operation === "execute") { setLiveSteps([]); setArenaRun(""); }
    if (operation === "benchmark" || operation === "experiment") { setBenchmarkId(""); setPair(0); }
    if (operation.endsWith("/reset")) setDetail(undefined);
    let completed = false;
    function apply(message: WireMessage) {
      switch (message.type) {
        case "snapshot": setData(message.snapshot); break;
        case "stage": setStage(message.stage); break;
        case "event":
          setData((prior) => ({ ...prior, events: [message.event, ...prior.events].slice(0, 300) }));
          if (message.event.agent) setActive(message.event.agent);
          if ((message.event.kind === "retain" || message.event.kind === "recall") && message.event.status === "success") {
            setTransfer(message.event);
            clearTimeout(transferTimer.current);
            transferTimer.current = setTimeout(() => setTransfer(undefined), 3300);
          }
          break;
        case "step": if (operation === "execute") setLiveSteps((prior) => [...prior, message.step]); break;
        case "done":
          completed = true;
          if (operation === "experiment") setStage(5);
          if (operation === "execute" && message.executionId) setArenaRun(message.executionId);
          break;
        case "error": throw new Error(message.message);
      }
    }
    try {
      const response = await fetch(`/api/${operation}`, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...options, local: forceLocal, requestId: window.crypto.randomUUID() }),
      });
      if (!response.ok) throw new Error((await response.json()).error || "Request failed.");
      if (!response.body) throw new Error("The execution stream is unavailable.");
      const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
      try {
        let buffer = "";
        while (true) {
          const result = await reader.read();
          if (result.done) break;
          buffer += result.value;
          const lines = buffer.split("\n");
          buffer = lines.pop() ?? "";
          for (const line of lines) if (line) apply(JSON.parse(line));
        }
        if (buffer.trim()) apply(JSON.parse(buffer));
      } finally {
        await reader.cancel().catch(() => {});
        reader.releaseLock();
      }
      if (!completed) throw new Error("The connection closed before the operation completed.");
      if (operation === "demo/reset") {
        setArenaRun(""); setLiveSteps([]); setBenchmarkId(""); setPair(0); setTransfer(undefined);
        clearTimeout(transferTimer.current);
      }
      setNotice(operation.endsWith("/reset") ? "Workspace view reset." : operation === "experiment" ? "Experiment completed. Comparison available." : "Execution completed.");
    } catch (error) {
      setAlert(error instanceof Error ? error.message : "Operation failed.");
      const state = await fetch("/api/state", { cache: "no-store" }).catch(() => undefined);
      if (state?.ok) setData(await state.json());
    } finally {
      setBusy(""); setActive(undefined); locked.current = false;
    }
  }

  const runExperiment = () => { go("command"); void operate("experiment"); };
  const sessionMetrics = [
    { label: "Active agents", value: agentIds.length, icon: Radio, shade: "cyan", detail: "Registered and available" },
    { label: "Verified experiences", value: data.experiences.filter((item) => item.verificationStatus === "verified").length, icon: Database, shade: "violet", detail: "Retained in memory" },
    { label: "Cross-agent transfers", value: data.executions.reduce((total, item) => total + item.retrieved.length, 0), icon: GitBranch, shade: "blue", detail: "Retrieved by another agent" },
    { label: "Completed executions", value: data.executions.filter((item) => item.status !== "interrupted").length, icon: SquareTerminal, shade: "light", detail: "Simulator tasks resolved" },
    { label: "Successful recoveries", value: data.executions.filter((item) => item.status === "success").length, icon: BadgeCheck, shade: "green", detail: "Health checks passed" },
  ];
  const heading = {
    command: ["Command Center", "One Agent Fails. Every Agent Learns."],
    arena: ["Agent Arena", "Run an independent agent against a controlled incident."],
    vault: ["Memory Vault", "Inspect verified experiences and trace where each lesson was used."],
    benchmark: ["Benchmark Arena", "Compare the same incidents with collective memory disabled and enabled."],
  }[view];
  return <div className={`application ${presentation ? "presentation" : ""}`}>
    <aside className="sidebar">
      <button className="brand" onClick={() => go("command")}><span className="brand-icon"><Box size={24} strokeWidth={1.65}/></span><span><strong>BLACKBOX</strong><small>INTELLIGENCE NETWORK</small></span></button>
      <div className="side-main"><div className="side-caption">WORKSPACE</div>
        <nav aria-label="Workspace">{navigation.map(({ id, label, icon: Icon }) =>
          <button key={id} onClick={() => go(id)} aria-current={view === id ? "page" : undefined} className={view === id ? "nav-active" : ""}><Icon size={17}/><span>{label}</span>{view === id && <ChevronRight className="nav-chevron" size={14}/>}</button>
        )}</nav>
        <div className="side-caption agent-caption">AGENT NETWORK</div>
        <div className="side-agents">{agentIds.map((id) => {
          const Icon = agentIcons[id];
          return <button key={id} className={id} onClick={() => openAgent(id)}><span className="agent-sidebar-icon"><Icon size={15}/></span><span>{agents[id].name}<small>{agents[id].role}</small></span><i className={active === id ? "status-busy" : ""}/></button>;
        })}</div>
      </div>
      <div className="side-foot"><div><ScanLine size={15}/><span>Simulation environment</span></div><small>Infrastructure operations are simulated.</small></div>
    </aside>

    <main className="workspace">
      <header className="topbar"><div className="breadcrumb"><span>Workspace</span><ChevronRight size={13}/><strong>{navigation.find((item) => item.id === view)?.label}</strong></div>
        <div className="utility"><span className={`mode ${displayedMode === "DEGRADED" ? "degraded" : ""}`} title={data.health.notice}><i/>{displayedMode}</span><span className="util-divider"/>
          {view === "command" && <button className={presentation ? "button secondary" : "icon-button"} aria-label={presentation ? "Exit presentation" : "Presentation mode"} title={presentation ? "Exit presentation" : "Presentation mode"} aria-pressed={presentation} onClick={() => setPresentation((value) => !value)}>{presentation ? <><Minimize size={15}/> Exit presentation</> : <Maximize size={16}/>}</button>}
          <button className="icon-button" aria-label="Reset demo" title="Reset demo" disabled={Boolean(busy)} onClick={() => setDetail({ type: "reset", id: "demo" })}><RotateCcw size={16}/></button></div>
      </header>
      <div className="page-content" key={view}>
        <div className="page-heading"><div><span className="overline"><span className="heading-rule"/> COLLECTIVE INTELLIGENCE INFRASTRUCTURE</span><h1>{heading[0]}</h1><p>{heading[1]}</p></div>
          <div className="heading-actions">
            {view === "command" && <><button className="button secondary" onClick={() => go("vault")}><Database size={15}/> View Memory</button><button className="button primary" onClick={runExperiment} disabled={Boolean(busy)}><Play size={15}/> Run Experiment</button></>}
            {view === "benchmark" && <><button className="button secondary" onClick={() => setDetail({ type: "reset", id: "benchmark" })} disabled={Boolean(busy) || !data.benchmarks.length}><RotateCcw size={15}/> Reset history</button><button className="button primary" onClick={() => void operate("benchmark")} disabled={Boolean(busy)}><FlaskConical size={15}/> {busy === "benchmark" ? "Running suite…" : "Run benchmark suite"}</button></>}
          </div>
        </div>
        <div className="status-strip"><span><span className="small-dot green"/> SIMULATOR READY</span><span className="status-strip-divider"/><span title={data.health.notice}>{local ? "Local fallback selected" : data.health.notice}</span>
          {(data.health.aiConfigured || data.health.memoryConfigured) && <button className="text-button mode-switch" onClick={() => setLocal((value) => !value)} disabled={Boolean(busy)}>{local ? "Use configured providers" : "Use local fallback"} <ArrowRight size={13}/></button>}
        </div>
        {alert && <div className="alert" role="alert"><CircleAlert size={17}/><span>{alert}</span><button className="icon-button" onClick={() => setAlert("")} aria-label="Dismiss error"><X size={15}/></button></div>}

        {view === "command" && <>
          <div className="metric-grid">{sessionMetrics.map(({ label, value, icon: Icon, shade, detail: description }) => <section className="metric-card" key={label}>
            <div className="metric-top"><span className={`metric-icon ${shade}`}><Icon size={16}/></span><span>{label}</span></div>
            <strong key={value}>{String(value).padStart(2, "0")}</strong><small>{description}</small>
          </section>)}</div>
          <div className="dashboard-grid">
            <section className="panel activity-panel"><div className="panel-head"><span className="panel-title"><Pulse size={16}/> Agent activity</span><span className="live-pulse" title={busy ? "Executing" : "Listening"}/></div>
              {data.events.length ? <div className="activity-list" aria-label="Live agent activity" role="log">{data.events.slice(0, 36).map((item) => {
                const Icon = eventIcons[item.kind];
                const matched = data.experiences.find((entry) => entry.id === item.experienceId);
                return <div className={`activity-row ${item.status}`} key={item.id}><span className="event-icon"><Icon size={13}/></span><div><div className="activity-meta"><span>{item.agent ? agents[item.agent].name : "SYSTEM"}</span><time dateTime={item.timestamp}>{time(item.timestamp)}</time></div>{matched ? <button className="event-title" onClick={() => openMemory(matched)}>{item.title} <ArrowUpRight size={12}/></button> : <strong>{item.title}</strong>}<p>{item.detail}</p></div></div>;
              })}</div> : <Empty icon={<AudioLines size={23}/>} title="Awaiting activity">Agent decisions and simulator results will appear here.</Empty>}
              <div className="feed-footer"><span className="small-dot green"/> {busy ? "Receiving events" : "Event stream listening"}</div>
            </section>
            <Network key={String(presentation)} presentation={presentation} snapshot={data} transfer={transfer} active={active} onAgent={openAgent} onVault={() => go("vault")}/>
            <section className="panel memory-panel"><div className="panel-head"><span className="panel-title"><Database size={16}/> Collective memory</span><span className="chip">{data.experiences.length}</span></div>
              {data.experiences.length ? <div className="memory-feed">{data.experiences.slice(0, 8).map((item) => <MemoryCard key={item.id} item={item} compact open={() => openMemory(item)}/>)}</div>
                : <Empty icon={<Box size={24}/>} title="Memory vault is empty">Verified lessons appear here after an agent runs an incident.</Empty>}
              <button className="feed-footer vault-link" onClick={() => go("vault")}>Open Memory Vault <ArrowUpRight size={14}/></button>
            </section>
          </div>
          <section className="experiment-panel">
            <div className="experimental-top"><div className="exp-icon"><Zap size={23} strokeWidth={1.6}/></div><div><div className="overline">SIGNATURE EXPERIMENT</div><h2>The Knowledge Transfer Experiment</h2><p>Watch ATLAS record a failed recovery and NEXUS use the lesson in a related incident.</p></div>
              <button className="button primary experiment-button" onClick={runExperiment} disabled={Boolean(busy)}>{busy === "experiment" ? <span className="spinner"/> : demoReport ? <RotateCcw size={16}/> : <Zap size={16}/>}
                {busy === "experiment" ? "Experiment running…" : demoReport ? "Replay knowledge transfer" : "Initiate knowledge transfer"}<ArrowRight size={16}/></button></div>
            <div className="experiment-steps" aria-label="Experiment stages">{stages.map((label, index) => <div key={label} className={stage === index + 1 ? "current-stage" : stage > index + 1 || (!stage && demoReport) ? "done-stage" : ""}><span>{stage > index + 1 || (!stage && demoReport) ? <Check size={14}/> : `0${index + 1}`}</span>{label}</div>)}</div>
            <div className="experiment-mode"><span className="small-dot violet"/> Reproducible deterministic preset <span>·</span> {local || !data.health.memoryConfigured ? "Local vault" : "Hindsight"}</div>
          </section>
          {demoReport && <section className="panel results-panel"><div className="panel-head"><span className="panel-title"><FlaskConical size={16}/> Learning comparison</span><button className="text-button" onClick={() => go("benchmark")}>Benchmark Arena <ArrowUpRight size={14}/></button></div><BenchmarkView report={demoReport} data={data} selection={0} setSelection={() => {}} onMemory={openMemory} onExecution={openExecution} compact/></section>}
        </>}

        {view === "arena" && <div className="arena-layout">
          <section className="panel arena-setup">
            <div className="panel-head"><span className="panel-title"><SquareTerminal size={16}/> Incident setup</span><span className="chip">SIMULATION</span></div>
            <div className="setup-content">
              <label className="control-label">Operator</label><div className="agent-select">{agentIds.map((id) =>
                <button key={id} className={agent === id ? "chosen" : ""} aria-pressed={agent === id} disabled={Boolean(busy)} onClick={() => setAgent(id)}><AgentTag id={id}/></button>
              )}</div>
              <label className="control-label" htmlFor="scenario">Incident scenario</label>
              <select id="scenario" value={scenarioId} disabled={Boolean(busy)} onChange={(event) => { setScenarioId(event.target.value); setMatchNotice(""); }}>{scenarios.map((item) => <option key={item.id} value={item.id}>{item.title}</option>)}</select>
              <p className="scenario-description">{scenario.problem}</p>
              <ul className="symptoms">{scenario.symptoms.map((item) => <li key={item}>{item}</li>)}</ul>
              <details className="incident-input">
                <summary>Match an incident description</summary>
                <label htmlFor="incident-description" className="sr-only">Incident description</label>
                <textarea id="incident-description" rows={3} maxLength={600} value={incidentDescription} disabled={Boolean(busy)} placeholder="Describe the service and the symptoms you observed" onChange={(event) => { setIncidentDescription(event.target.value); setMatchNotice(""); }}/>
                <button className="button secondary" disabled={Boolean(busy) || !incidentDescription.trim()} onClick={() => {
                  const match = matchScenario(incidentDescription);
                  if (!match) {
                    setMatchNotice("No supported incident matched. Add service and symptom details or choose a scenario above.");
                    return;
                  }
                  setScenarioId(match); setArenaRun(""); setLiveSteps([]);
                  setMatchNotice(`Matched ${getScenario(match).title}. The simulation will use the listed symptoms and initial environment.`);
                }}>Match scenario</button>
                {matchNotice && <p role="status">{matchNotice}</p>}
              </details>
              <div className="switch-row"><div><strong>Collective memory</strong><small>Recall and retain verified experiences</small></div><button className="switch" type="button" role="switch" aria-label="Collective memory" aria-checked={memory} disabled={Boolean(busy)} onClick={() => setMemory((value) => !value)}><span/></button></div>
              <div className="arena-buttons"><button className="button primary" disabled={Boolean(busy)} onClick={() => void operate("execute", { agent, scenarioId, memoryEnabled: memory })}>{busy === "execute" ? <span className="spinner"/> : <Play size={15}/>} {busy === "execute" ? "Executing incident…" : "Start execution"}</button>
                <button className="button secondary" disabled={Boolean(busy)} onClick={() => { setAgent("atlas"); setScenarioId("pool-exhaustion"); setMemory(true); setArenaRun(""); setLiveSteps([]); setIncidentDescription(""); setMatchNotice(""); }}>Reset arena</button></div>
              <details className="arena-history"><summary><History size={15}/> Agent history</summary>{data.executions.filter((item) => item.agent === agent).slice(0, 8).map((item) => <button className="history-row" key={item.id} onClick={() => { setArenaRun(item.id); setLiveSteps([]); }}><span>{getScenario(item.scenarioId).title}</span><Outcome status={item.status}/></button>)}</details>
            </div>
          </section>
          <div className="arena-output">
            <section className="panel"><div className="panel-head"><span className="panel-title"><Workflow size={16}/> Initial environment</span><span className="chip">OBSERVABLE STATE</span></div><EnvironmentSummary env={run?.initial ?? scenario.initial}/></section>
            <section className="panel execution-panel"><div className="panel-head"><span className="panel-title"><Pulse size={16}/> Execution timeline</span>{run ? <Outcome status={run.status}/> : busy === "execute" ? <span className="chip">RUNNING</span> : null}</div>
              {run && <div className="run-meta"><AgentTag id={run.agent}/><span>{getScenario(run.scenarioId).title}</span><span>{run.mode} · {run.backend} · {run.elapsedMs} ms</span></div>}
              {run || liveSteps.length ? <Timeline steps={run?.steps ?? liveSteps} run={run} onMemory={openMemory}/> : <Empty icon={<ActivityGlyph/>} title={busy === "execute" ? "Agent is evaluating the incident" : "No execution selected"}>Simulator actions, evidence and state changes appear as they occur.</Empty>}
              {run && <div className="last-state"><h3>Final environment</h3><EnvironmentSummary env={run.final}/></div>}
            </section>
          </div>
        </div>}

        {view === "vault" && <Vault items={data.experiences} onMemory={openMemory}/>}
        {view === "benchmark" && <div className="benchmark-layout">
          <section className="panel"><div className="panel-head"><span className="panel-title"><FlaskConical size={16}/> {report?.title ?? "Benchmark comparison"}</span>{busy === "benchmark" && <span className="chip">RUNNING SUITE</span>}</div>
            <BenchmarkView report={report} data={data} selection={pair} setSelection={setPair} onExecution={openExecution} onMemory={openMemory}/>
          </section>
          <section className="panel history-panel"><div className="panel-head"><span className="panel-title"><History size={16}/> Benchmark history</span><span className="chip">{data.benchmarks.length}</span></div>
            {data.benchmarks.length ? data.benchmarks.map((item) => <button className={`history-select ${report?.id === item.id ? "selected-history" : ""}`} key={item.id} onClick={() => { setBenchmarkId(item.id); setPair(0); }}><strong>{item.title}</strong><span>{stamp(item.createdAt)} · {item.pairs.length} paired</span></button>) : <Empty icon={<History size={22}/>} title="No benchmark history">Completed comparisons will appear here.</Empty>}
          </section>
        </div>}
        <footer className="site-foot"><span><Box size={15}/> BLACKBOX</span><span>Collective intelligence infrastructure</span><span>All infrastructure operations are simulated</span></footer>
      </div>
    </main>

    {notice && <div className="toast" role="status"><Check size={17}/><span>{notice}</span><button className="icon-button" onClick={() => setNotice("")} aria-label="Dismiss notification"><X size={15}/></button></div>}

    {detail && <Drawer key={detail.type + detail.id} title={detail.type === "agent" ? agents[detail.id].name : detail.type === "memory" ? "Experience details" : detail.type === "reset" ? "Reset workspace" : "Execution details"} close={() => setDetail(undefined)}>
      {detail.type === "reset" && <div className="drawer-section"><p>{detail.id === "demo" ? "Start a fresh local workspace and clear its execution, memory, and benchmark history. Hindsight documents from this session remain in the configured bank." : "Clear recorded comparisons from Benchmark Arena. Individual executions remain available in agent history."}</p>
        <button className="button danger-button" onClick={() => void operate(detail.id === "demo" ? "demo/reset" : "benchmark/reset")}><RotateCcw size={15}/> {detail.id === "demo" ? "Reset demo" : "Clear comparisons"}</button></div>}
      {detail.type === "agent" && <><div className="drawer-section"><AgentTag id={detail.id}/><h3>{agents[detail.id].role}</h3><p>{agents[detail.id].instruction}</p><button className="button secondary" onClick={() => { setAgent(detail.id); setDetail(undefined); go("arena"); }}>Open in Agent Arena <ArrowRight size={15}/></button></div>
        <div className="drawer-section"><h3>Execution history</h3>{data.executions.some((item) => item.agent === detail.id) ? data.executions.filter((item) => item.agent === detail.id).map((item) =>
          <button className="history-row" key={item.id} onClick={() => openExecution(item)}><span>{getScenario(item.scenarioId).title}<small>{stamp(item.startedAt)}</small></span><Outcome status={item.status}/></button>
        ) : <Empty icon={<History size={19}/>} title="No executions recorded"/>}</div></>}
      {chosenMemory && <><div className="drawer-section"><div className="drawer-tags"><AgentTag id={chosenMemory.sourceAgentId}/><Outcome status={chosenMemory.outcomeStatus}/><span className="chip">{chosenMemory.backend}</span></div><h3>{chosenMemory.incident}</h3><p>{chosenMemory.problemDescription}</p>
        <div className="lesson-callout"><BadgeCheck size={19}/><div><strong>Verified simulation experience</strong><p>{chosenMemory.extractedLesson}</p><small>Lesson source · {chosenMemory.lessonSource}</small></div></div>
        <dl className="record"><dt>Experience ID</dt><dd className="mono">{chosenMemory.id}</dd><dt>Recorded</dt><dd>{stamp(chosenMemory.createdAt)}</dd><dt>Domain</dt><dd>{chosenMemory.domain}</dd><dt>Action</dt><dd>{actions[chosenMemory.actionTaken]}</dd><dt>Expected outcome</dt><dd>{chosenMemory.expectedOutcome}</dd><dt>Actual outcome</dt><dd>{chosenMemory.actualOutcome}</dd><dt>Verification</dt><dd>{chosenMemory.verificationStatus}</dd></dl></div>
        <div className="drawer-section"><h3>Original environment</h3><EnvironmentSummary env={chosenMemory.environmentContext}/><h3>Recorded evidence</h3><ul className="symptoms">{chosenMemory.evidence.map((item) => <li key={item}>{item}</li>)}</ul>
          {data.executions.some((item) => item.id === chosenMemory.executionId) && <button className="text-button" onClick={() => setDetail({ type: "execution", id: chosenMemory.executionId })}>Inspect source execution <ArrowUpRight size={14}/></button>}</div>
        <div className="drawer-section"><h3>Transfer history</h3>{data.executions.filter((item) => item.retrieved.some(({ experience }) => experience.id === chosenMemory.id)).map((item) => <button className="history-row transfer-history" key={item.id} onClick={() => openExecution(item)}>
          <span><AgentTag id={chosenMemory.sourceAgentId}/> <ArrowRight size={13}/> <AgentTag id={item.agent}/><small>{getScenario(item.scenarioId).title} · {stamp(item.startedAt)}</small><small>{item.steps.some((step) => step.memoryIds.includes(chosenMemory.id)) ? "Retrieved and cited in decision" : "Retrieved"}</small></span><Outcome status={item.status}/></button>)}
          {!data.executions.some((item) => item.retrieved.some(({ experience }) => experience.id === chosenMemory.id)) && <p>This experience has no recorded cross-agent retrievals.</p>}</div></>}
      {chosenRun && <><div className="drawer-section"><div className="drawer-tags"><AgentTag id={chosenRun.agent}/><Outcome status={chosenRun.status}/></div><h3>{getScenario(chosenRun.scenarioId).title}</h3><p>{getScenario(chosenRun.scenarioId).problem}</p>
        <dl className="record"><dt>Execution ID</dt><dd className="mono">{chosenRun.id}</dd><dt>Started</dt><dd>{stamp(chosenRun.startedAt)}</dd><dt>Decision mode</dt><dd>{chosenRun.mode}</dd><dt>Shared memory</dt><dd>{chosenRun.memoryEnabled ? chosenRun.backend : "Disabled"}</dd><dt>Measured time</dt><dd>{chosenRun.elapsedMs} ms</dd><dt>Decision calls</dt><dd>{chosenRun.llmCalls}</dd></dl></div>
        <div className="drawer-section"><h3>Execution timeline</h3><Timeline steps={chosenRun.steps} run={chosenRun} onMemory={openMemory}/></div><div className="drawer-section"><h3>Final environment</h3><EnvironmentSummary env={chosenRun.final}/></div></>}
    </Drawer>}
  </div>;
}

function ActivityGlyph() {
  return <Pulse size={23}/>;
}
