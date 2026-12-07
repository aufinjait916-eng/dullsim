import React from 'react';
import { Lock } from 'lucide-react';
import { MACHINE_PROFILES, MachineId } from '../types/cnc';

interface MachineSwitcherProps {
  activeMachine: MachineId;
  onSelectMachine: (machine: MachineId) => void;
  onLogout?: () => void;
}

export const MachineSwitcher: React.FC<MachineSwitcherProps> = ({
  activeMachine,
  onSelectMachine,
  onLogout,
}) => {
  const currentProfile =
    MACHINE_PROFILES.find((m) => m.id === activeMachine) ?? MACHINE_PROFILES[0];

  return (
    <div className="px-4 py-3 bg-white border-b border-slate-200 space-y-2 shrink-0">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <span className="text-xs font-semibold text-slate-900 whitespace-nowrap">
            CNC Machine
          </span>
          <span className="text-slate-300" aria-hidden="true">·</span>
          <span className="text-[11px] text-slate-500 truncate">
            {currentProfile.subtitle}
          </span>
        </div>
        {onLogout && (
          <button
            type="button"
            onClick={onLogout}
            title="Lock workspace"
            aria-label="Lock workspace"
            className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium text-slate-600 hover:text-slate-900 hover:bg-slate-100 rounded border border-slate-200 transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600"
          >
            <Lock className="w-3 h-3" />
            <span>Lock</span>
          </button>
        )}
      </div>
      <div
        role="group"
        aria-label="Select CNC machine"
        className="grid grid-cols-2 gap-1 p-1 bg-slate-100 rounded-md border border-slate-200"
      >
        {MACHINE_PROFILES.map((profile) => {
          const isActive = profile.id === activeMachine;
          return (
            <button
              key={profile.id}
              type="button"
              aria-pressed={isActive}
              onClick={() => onSelectMachine(profile.id)}
              className={`px-3 py-1.5 text-xs font-semibold rounded transition-colors whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 ${
                isActive
                  ? 'bg-slate-900 text-white'
                  : 'text-slate-600 hover:text-slate-900 hover:bg-white/60'
              }`}
            >
              {profile.name}
            </button>
          );
        })}
      </div>
    </div>
  );
};
