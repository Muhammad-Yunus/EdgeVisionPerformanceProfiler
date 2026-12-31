import {
  Activity,
  AlignLeft,
  Cpu,
  HardDrive,
  GitBranch,
  TerminalSquare,
} from 'lucide-react';
import type { ProfilerTab } from '../../shared/types';

interface TopHeaderProps {
  activeTab: ProfilerTab;
  onSelectTab: (tab: ProfilerTab) => void;
}

const NAV_TABS: { id: ProfilerTab; label: string; icon: typeof Activity }[] = [
  { id: 'timeline', label: 'Trace Timeline', icon: Activity },
  { id: 'flamegraph', label: 'CPU Flame Graph', icon: AlignLeft },
  { id: 'pmu', label: 'TPU PMU Counters', icon: Cpu },
  { id: 'ion', label: 'ION Memory', icon: HardDrive },
  { id: 'model', label: 'Model Graph', icon: GitBranch },
  { id: 'logs', label: 'MMF / Kernel Logs', icon: TerminalSquare },
];

export function TopHeader({ activeTab, onSelectTab }: TopHeaderProps) {
  return (
    <header className="relative h-[82px] shrink-0 bg-[#6E716F] select-none overflow-hidden">
      {/* Seamless off-white workspace top strip along bottom of header, rounded on far right */}
      <div
        aria-hidden="true"
        className="absolute bottom-0 inset-x-0 h-[16px] bg-[#EAE9E2] rounded-tr-[16px] z-0"
      />

      {/* Smooth 1:1 SVG curve: even 9px circular concave notch around X button (center 21,21) + smooth sweeping slope on right */}
      <svg
        aria-hidden="true"
        width="416"
        height="82"
        viewBox="0 0 416 82"
        className="absolute left-0 top-0 h-[82px] w-[416px] z-[5] pointer-events-none"
      >
        <path
          d="M0,82 L0,60 C0,51 9,47 21,47 C35.36,47 47,35.36 47,21 C47,9 53,0 66,0 L308,0 C344,0 358,18 374,42 C386,59 398,66 416,66 L416,82 Z"
          fill="#EAE9E2"
        />
      </svg>

      {/* Edge Vision lockup vertically centered with circular X button and Trace Timeline pill */}
      <div className="absolute top-0 h-[62px] left-0 pl-[64px] pr-[36px] z-10 flex flex-col justify-center">
        <h1 className="font-display text-[26px] xl:text-[27px] leading-[1.05] font-semibold tracking-[-0.025em] text-[#171916] whitespace-nowrap">
          Edge Vision
        </h1>
        <p className="text-[11px] leading-tight text-[#4A4C47] mt-0.5 whitespace-nowrap">
          Performance Profiler · Milk-V Duo S (SG2000)
        </p>
      </div>

      {/* Navigation bar: active = solid white pill, inactive = subtle glassy translucent pill */}
      <nav
        aria-label="Profiler views"
        className="absolute right-1 xl:right-2 top-0 h-[62px] z-20 flex items-center gap-2 2xl:gap-3 max-w-[calc(100%-370px)] overflow-x-auto"
      >
        {NAV_TABS.map(({ id, label, icon: Icon }) => {
          const isActive = activeTab === id;
          return (
            <button
              key={id}
              type="button"
              onClick={() => onSelectTab(id)}
              className={`flex items-center gap-1.5 rounded-full text-[11.5px] 2xl:text-[12.5px] font-medium whitespace-nowrap shrink-0 transition-all duration-150 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#C7F233] ${
                isActive
                  ? 'bg-white text-[#1A1B1A] px-3.5 2xl:px-[18px] py-[9px] shadow-[0_2px_6px_rgba(0,0,0,0.16)]'
                  : 'bg-white/[0.12] border border-white/[0.16] backdrop-blur-md text-[#F2F2EE] hover:bg-white/[0.2] hover:text-white px-3 2xl:px-[18px] py-[9px]'
              }`}
            >
              <Icon className="w-[14px] h-[14px] stroke-[1.65] shrink-0" />
              <span>{label}</span>
            </button>
          );
        })}
      </nav>
    </header>
  );
}
