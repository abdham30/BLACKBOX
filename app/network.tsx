"use client";

import { useMemo } from "react";
import { Activity, Box, Crosshair, GitBranch, Maximize, Minus, Plus, Shield, Workflow } from "lucide-react";
import { Background, BackgroundVariant, Handle, Position, ReactFlow, useReactFlow, type Edge, type Node, type NodeProps } from "@xyflow/react";
import { agents, agentIds, type Activity as NetworkEvent, type AgentId, type Snapshot } from "../lib/contracts";

export const agentIcons = { atlas: Activity, sentinel: Shield, nexus: GitBranch };
type AgentNode = Node<{ agent: AgentId; runs: number; memories: number; recent?: string; active: boolean; open: () => void }, "agent">;
type CoreNode = Node<{ active: boolean; open: () => void }, "core">;

function AgentTile({ data }: NodeProps<AgentNode>) {
  const { agent, runs, memories, recent, active, open } = data;
  const meta = agents[agent];
  const Icon = agentIcons[agent];
  const position = agent === "sentinel" ? Position.Left : Position.Right;
  return (
    <div className={`agent-node ${agent} ${active ? "node-active" : ""}`}>
      <Handle type="target" position={position} isConnectable={false} />
      <Handle type="source" position={position} isConnectable={false} />
      <button className="node-button nodrag nopan" onClick={open} aria-label={`Inspect ${meta.name} execution history`}>
        <span className="agent-node-top"><span className="node-icon"><Icon size={17} /></span><span className="node-name">{meta.name}<small>{active ? "Processing" : "Ready"}</small></span><i /></span>
        <span className="node-counts"><span>{runs} tasks</span><span>{memories} lessons</span></span>
      </button>
      <div className="node-hover">{recent || "Awaiting first execution"}</div>
    </div>
  );
}

function CoreTile({ data }: NodeProps<CoreNode>) {
  return (
    <div className={`core-node ${data.active ? "core-active" : ""}`}>
      {[Position.Left, Position.Right].map((position) => <span key={position}>
        <Handle type="target" id={position} position={position} isConnectable={false} />
        <Handle type="source" id={position} position={position} isConnectable={false} />
      </span>)}
      <button onClick={data.open} className="core-button nodrag nopan" aria-label="Inspect collective memory">
        <span className="core-outer"><span className="core-inner"><Box size={37} strokeWidth={1.5} /></span></span>
        <strong>BLACKBOX</strong><small>SHARED MEMORY</small>
      </button>
    </div>
  );
}

const nodeTypes = { agent: AgentTile, core: CoreTile };

function ZoomControls() {
  const graph = useReactFlow();
  return <div className="zoom-controls">
    <button aria-label="Zoom in" title="Zoom in" onClick={() => graph.zoomIn({ duration: 180 })}><Plus size={14} /></button>
    <button aria-label="Zoom out" title="Zoom out" onClick={() => graph.zoomOut({ duration: 180 })}><Minus size={14} /></button>
    <button aria-label="Fit graph" title="Fit graph" onClick={() => graph.fitView({ duration: 220, padding: 0.14 })}><Maximize size={13} /></button>
  </div>;
}

export function Network({ snapshot, transfer, active, onAgent, onVault, presentation }: {
  snapshot: Snapshot; transfer?: NetworkEvent; active?: AgentId; onAgent: (id: AgentId) => void; onVault: () => void; presentation: boolean;
}) {
  const nodes: (AgentNode | CoreNode)[] = [
    { id: "atlas", type: "agent", position: { x: 0, y: 16 }, data: agentData("atlas") },
    { id: "sentinel", type: "agent", position: { x: 348, y: 127 }, data: agentData("sentinel") },
    { id: "nexus", type: "agent", position: { x: 16, y: 239 }, data: agentData("nexus") },
    { id: "core", type: "core", position: { x: 182, y: 89 }, data: { active: Boolean(transfer), open: onVault } },
  ];
  function agentData(agent: AgentId) {
    const runs = snapshot.executions.filter((run) => run.agent === agent);
    return {
      agent, runs: runs.length, memories: snapshot.experiences.filter((item) => item.sourceAgentId === agent).length,
      recent: snapshot.events.find((item) => item.agent === agent)?.title,
      active: active === agent || transfer?.source === agent || transfer?.agent === agent, open: () => onAgent(agent),
    };
  }
  const edges = useMemo<Edge[]>(() => agentIds.map((agent) => {
    const returning = transfer?.kind === "recall" && transfer.agent === agent;
    const moving = transfer?.agent === agent || transfer?.source === agent;
    const side = agent === "sentinel" ? "right" : "left";
    return {
      id: `link-${agent}`, source: returning ? "core" : agent, target: returning ? agent : "core",
      ...(returning ? { sourceHandle: side } : { targetHandle: side }),
      type: "smoothstep", animated: moving,
      style: { stroke: moving ? agents[agent].color : "#34334e", strokeWidth: moving ? 2.6 : 1.5 },
    };
  }), [transfer]);
  return <section className="panel graph-panel" aria-label="Collective Intelligence Graph">
    <div className="panel-head">
      <span className="panel-title"><Workflow size={16} /> Intelligence topology</span>
      <span className="chip topology-live"><i /> {transfer ? "TRANSFERRING" : "ONLINE"}</span>
    </div>
    <div className={`graph-canvas ${transfer ? "graph-transfer" : ""}`}>
      <div className="graph-coordinate" aria-hidden="true"><Crosshair size={12} /> NETWORK MAP</div>
      <ReactFlow nodes={nodes} edges={edges} nodeTypes={nodeTypes} fitView fitViewOptions={{ padding: 0.12, maxZoom: presentation ? 1.5 : 1.12 }}
        nodesDraggable={false} nodesConnectable={false} nodesFocusable={false} edgesFocusable={false}
        zoomOnScroll={false} panOnScroll={false} minZoom={0.27} maxZoom={1.65}>
        <Background variant={BackgroundVariant.Dots} gap={19} size={1} color="#323448" />
        <ZoomControls />
      </ReactFlow>
      {transfer && <span className="transfer-label" role="status">{transfer.kind === "retain" ? "New experience acquired" : "Experience retrieved"}<b>{transfer.detail}</b></span>}
    </div>
    <div className="graph-footer"><span><i className="small-dot cyan" /> Agent nodes</span><span><i className="small-dot violet" /> Shared memory</span><span className="graph-footer-end"><Crosshair size={12} /> {agentIds.length} nodes connected</span></div>
  </section>;
}
