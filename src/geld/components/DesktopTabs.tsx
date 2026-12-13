import { Home, Mails, CalendarRange, Plus } from 'lucide-react'
import { useGeldStore, type GeldTab } from '../store/geldStore'

const TABS: { id: GeldTab; label: string; Icon: typeof Home }[] = [
  { id: 'home',       label: 'Home',       Icon: Home },
  { id: 'enveloppen', label: 'Enveloppen', Icon: Mails },
  { id: 'jaar',       label: 'Jaar',       Icon: CalendarRange },
]

// Desktop: kop met titel, tabs en "Nieuw" (vervangt de zwevende tabbar onderin)
export function DesktopTabs({ onAdd }: { onAdd: () => void }) {
  const activeTab = useGeldStore(s => s.activeTab)
  const setActiveTab = useGeldStore(s => s.setActiveTab)
  return (
    <div className="flex items-center gap-4 mb-5">
      <h1 className="t-page m-0">Geld</h1>
      <div className="flex items-center gap-1 p-1 rounded-2xl bg-white/[0.04] border border-white/[0.08]" role="tablist">
        {TABS.map(({ id, label, Icon }) => (
          <button key={id} role="tab" aria-selected={activeTab === id} onClick={() => setActiveTab(id)}
            className={`flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl border-none cursor-pointer text-[13px] transition-colors ${
              activeTab === id ? 'bg-white/[0.09] text-accent font-semibold' : 'bg-transparent text-white/50 font-medium hover:text-white/80'
            }`}>
            <Icon size={15} /> {label}
          </button>
        ))}
      </div>
      <button onClick={onAdd}
        className="ml-auto flex items-center gap-1.5 px-4 py-2 rounded-2xl bg-accent border-none cursor-pointer text-[13px] font-bold active:scale-95 transition-transform"
        style={{ color: 'var(--on-accent, #000)' }}>
        <Plus size={16} strokeWidth={2.5} /> Nieuw
      </button>
    </div>
  )
}
