import type { ReactNode } from 'react';
import { FlaskConical, Wrench } from 'lucide-react';
import { useSimulationStore, type CockpitTab } from '@/store/simulationStore';

// TEN TABS, EACH ONE A DIFFERENT QUESTION (2026-09-30: Intelligence, Orchestration and Events became OTTO-Q and Agent).
//   Background   — what this screen shows and why OTTO-Q is built the way it is: the data, the Monte Carlo worlds, the
//                  agentic layers, the safety harness, what it solves, and why it is agnostic (Chase, 2026-10-02)
//   Control      — run the world: scenario, transport, speed, variability, injections
//   OTTO-Q       — how OTTO-Q moves the depot: every car as a dot in a living funnel of the engine's layers, each decision
//                  the engine records flashing along its path; tap a layer to look inside it
//   Agent        — the agent layer in plain English: what it read, what it chose, what the solver and the decide path did
//                  with it, and what OTTO-Q learns afterwards (challenger, research wing)
//   KPIs         — the five canonical KPIs for this run, plus live site readings
//   Runs         — run history, compare, and the Black Box download
//   Diagnostics  — what this cockpit can and cannot see of the engine's world
//   Copilot      — an on-demand model review of a sample of this run's decisions (PR #108 repaired it)
//   Value        — what OTTO-Q is worth at this depot: power bill, chargers, revenue time (night-2 sweep, otto-q-core 0575/0576)
//   Research     — what the research wing measured, built and recommends (otto-q-core 0793). RESEARCH, NOT LIVE: a flask
//                  marks the tab and a banner heads it, and nothing there changes the depot until a person ships it.
//                  The eleventh tab, so it has no number key.
//   Robotics     — the depot's robots as engineering CAD, every part to the last screw and washer, with each major
//                  function broken out (Chase, 2026-11-07). DESIGN DATA, NOT LIVE: a wrench marks the tab and a banner
//                  heads it. Right after OTTO-Q (Chase, 2026-11-13): it is key 4, and the tabs after it each move one
//                  key along (Value is 0; Research and Power have none).
// Removed from navigation 2026-09-30 (Chase: "a lot of redundancy and slop data"; design note
// docs/OTTO-Q-FUNNEL-AND-AGENT-TABS.md): Intelligence, Orchestration and Events showed the same facts three times
// (a car placed on a charger was a trail step, a stream row, a lifecycle tile and an event). Their sources stay in
// src/components/tabs for review, as PR #108 did. Earlier: Decisions, AI Summary, Swap-Test, Scorekeeper, Recall,
// Black Box (2026-09-23).
// Order (Chase, 2026-10-06): "background, followed by controls, followed by OTTO-Q, and then the rest". A viewer reads
// what the screen is, then runs it, then watches the engine.
const tabs: { id: CockpitTab; label: string }[] = [
  { id: 'background', label: 'Background' },
  { id: 'controls', label: 'Control' },
  { id: 'ottoq', label: 'OTTO-Q' },
  { id: 'robotics', label: 'Robotics' },
  { id: 'agent', label: 'Agent' },
  { id: 'kpis', label: 'KPIs' },
  { id: 'history', label: 'Runs' },
  { id: 'world', label: 'Diagnostics' },
  { id: 'copilot', label: 'Copilot' },
  { id: 'value', label: 'Value' },
  { id: 'research', label: 'Research' },
  // Power comes last: the number keys 1-0 belong to the first ten tabs.
  { id: 'power', label: 'Power' },
  // Capacity is the research lab's too (the flask marks it): the most cars a day before the wait for a post breaks.
  { id: 'capacity', label: 'Capacity' },
];

/** `trailing` sits at the header's top-right, outside the (wrapping) tab row: the panel's expand button. */
export const TabBar = ({ trailing }: { trailing?: ReactNode } = {}) => {
  const { activeTab, setActiveTab } = useSimulationStore();

  return (
    <div className="flex items-start border-b border-white/[0.06]">
      <div className="flex flex-wrap flex-1 min-w-0">
        {tabs.map((tab) => {
          const isOttoQ = tab.id === 'ottoq';
          return (
            <button
              key={tab.id}
              onClick={() => setActiveTab(tab.id)}
              className={`px-3 py-2.5 text-xs font-display uppercase tracking-[0.06em] transition-colors relative inline-flex items-center gap-1.5 ${
                activeTab === tab.id ? 'text-ink' : 'text-ink-faint hover:text-ink-dim'
              }`}
            >
              {/* OTTO-Q is the engine itself — the tab to open when someone asks what the AI is
                  doing. Violet dot so the eye finds it. */}
              {isOttoQ && <span className="w-1.5 h-1.5 rounded-full bg-violet-400 shrink-0" />}
              {/* Research is the research wing's, not the live depot's: the flask says so before the tab is opened. */}
              {(tab.id === 'research' || tab.id === 'capacity') && <FlaskConical size={11} aria-hidden className="text-amber-300 shrink-0" />}
              {/* Robotics is design data (the CAD), not the live depot: the wrench says so before the tab is opened. */}
              {tab.id === 'robotics' && <Wrench size={11} aria-hidden className="text-sky-300 shrink-0" />}
              {tab.label}
              {activeTab === tab.id && (
                <span className="absolute bottom-0 left-0 right-0 h-0.5 bg-brand-red" />
              )}
            </button>
          );
        })}
      </div>
      {trailing}
    </div>
  );
};
