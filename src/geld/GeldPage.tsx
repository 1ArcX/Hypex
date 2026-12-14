import { useEffect, useState } from 'react'
import { supabase } from '../supabaseClient'
import { useGeldStore } from './store/geldStore'
// @ts-ignore JS-module
import { useLiveStore } from '../live/liveStore'
import { useMonthNav } from './hooks/useMonthNav'
import { useExpenses } from './hooks/useExpenses'
import { useBudgetConfig } from './hooks/useBudgetConfig'
import { useRecurringIncome } from './hooks/useRecurringIncome'
import { useSavingsData } from './hooks/useSavingsData'
import { useYearExpenses } from './hooks/useYearExpenses'
import { useBudgetStats } from './hooks/useBudgetStats'
import { TabBar } from './components/TabBar'
import { DesktopTabs } from './components/DesktopTabs'
import { GeldWideContext, useMeasureWide } from './components/ui/layout'
import { ActionSheet, type GeldAction } from './components/ActionSheet'
import { Spinner } from './components/ui/Glass'
import { HomeView } from './views/HomeView'
import { EnveloppenView } from './views/EnveloppenView'
import { JaarView } from './views/JaarView'
import { WrappedStory } from './wrapped/WrappedStory'
import { SearchSheet } from './sheets/SearchSheet'
import { AnalyseSheet, AnalysePanel } from './sheets/AnalyseSheet'
import { InkomstenSheet } from './sheets/InkomstenSheet'
import { UitgavenSheet } from './sheets/UitgavenSheet'
import { EnvelopeSheet } from './sheets/EnvelopeSheet'
import { BankInboxSheet } from './sheets/BankInboxSheet'
import { useBank } from './hooks/useBank'
import { ExpenseModal } from './modals/ExpenseModal'
import { SavingsModal } from './modals/SavingsModal'
import { BudgetModal } from './modals/BudgetModal'
import { RecurringIncomeModal } from './modals/RecurringIncomeModal'
import { IncomeDayModal } from './modals/IncomeDayModal'
import type { Expense, ExpenseInput, RecurringSource } from './types'
import { monthEndOf, todayStr } from './lib/format'

export default function GeldPage({ userId, onClose }: { userId: string; onClose?: () => void }) {
  const activeTab = useGeldStore(s => s.activeTab)
  const searchOpen = useGeldStore(s => s.searchOpen)
  const setSearchOpen = useGeldStore(s => s.setSearchOpen)
  const refresh = useGeldStore(s => s.refresh)
  const { selYear, selMonth, isCurrentMonth } = useMonthNav()
  const [rootRef, wide] = useMeasureWide()

  // Data
  const { expenses, prevExpenses, loading: expensesLoading, deleteExpense } = useExpenses(userId)
  const { config, loading: configLoading, saveBudget } = useBudgetConfig(userId)
  const { pendingIncomeSource, saveRecurringIncome, confirmIncomeToday } = useRecurringIncome(userId, config, isCurrentMonth, expenses)
  const savings = useSavingsData(userId)
  const { yearExpenses } = useYearExpenses(userId)
  const stats = useBudgetStats({ expenses, prevExpenses, yearExpenses, config })

  // UI-state (modals & sheets)
  const [actionOpen, setActionOpen] = useState(false)
  const [showAdd, setShowAdd] = useState(false)
  const [showPlanned, setShowPlanned] = useState(false)
  const [showIncome, setShowIncome] = useState(false)
  const [showSavings, setShowSavings] = useState(false)
  const [showBudget, setShowBudget] = useState(false)
  const [showRecurring, setShowRecurring] = useState(false)
  const [showAnalyse, setShowAnalyse] = useState(false)
  const [showInkomsten, setShowInkomsten] = useState(false)
  const [showUitgaven, setShowUitgaven] = useState(false)
  const [uitgavenDay, setUitgavenDay] = useState<string | null>(null)
  const [uitgavenRange, setUitgavenRange] = useState<{ from: string; to: string } | null>(null)
  const [envelopeCat, setEnvelopeCat] = useState<string | null>(null)
  const [showBankInbox, setShowBankInbox] = useState(false)
  const [wrappedYear, setWrappedYear] = useState<number | null>(null)

  // Hypex Live: Claude laat iets in Geld zien → tab, envelop openen of uitgaven van een dag (met opgelichte uitgaven)
  const setActiveTab = useGeldStore(s => s.setActiveTab)
  const setMonth = useGeldStore(s => s.setMonth)
  const liveShow = useLiveStore((s: any) => s.show)
  useEffect(() => {
    if (!liveShow || liveShow.view !== 'geld' || Date.now() - liveShow.at > 8000) return
    const norm = (x: string) => String(x || '').toLowerCase().replace(/&/g, 'en').replace(/[^a-z0-9]+/g, ' ').trim()
    const tab = norm(liveShow.tab)
    // Zonder datum gaat het over nu: terug naar de huidige maand (na een eerdere sprong naar bv. november)
    if (!liveShow.date) { const n = new Date(); setMonth(n.getFullYear(), n.getMonth()) }
    // Analyse is een sheet (knop op Home), geen tab
    if (tab.startsWith('analy')) { setActiveTab('home'); setEnvelopeCat(null); setShowUitgaven(false); setShowAnalyse(true); return }
    if (tab) { setShowAnalyse(false); setActiveTab(tab.startsWith('envelop') ? 'enveloppen' : tab.startsWith('jaar') ? 'jaar' : 'home') }
    if (liveShow.category) {
      const want = norm(liveShow.category)
      const cat = stats.allCategories.find(c => norm(c.id) === want || norm(c.label) === want)
        || stats.allCategories.find(c => norm(c.label).includes(want) || want.includes(norm(c.label)))
      if (cat) { setShowUitgaven(false); setEnvelopeCat(cat.id) }
    } else if (liveShow.date || liveShow.ids?.length) {
      // Uitgaven van een dag of periode: eerst naar de juiste maand (30 nov staat niet in december).
      // Periode over twee maanden → de maand waarin hij eindigt.
      const from: string | null = liveShow.date || null
      const to: string | null = liveShow.to && liveShow.to > (from || '') ? liveShow.to : null
      const anchor = to || from
      if (anchor) setMonth(Number(anchor.slice(0, 4)), Number(anchor.slice(5, 7)) - 1)
      setEnvelopeCat(null)
      if (from && to) { setUitgavenDay(null); setUitgavenRange({ from, to }) }
      else { setUitgavenRange(null); setUitgavenDay(from) }
      setShowUitgaven(true)
    }
  }, [liveShow?.at]) // eslint-disable-line react-hooks/exhaustive-deps
  const bank = useBank(userId)
  const [addCategory, setAddCategory] = useState<string | undefined>(undefined)
  const [editing, setEditing] = useState<Expense | null>(null)
  const [editingSavings, setEditingSavings] = useState<Expense | null>(null)
  const [showEarlyIncome, setShowEarlyIncome] = useState<RecurringSource | null>(null)
  // Betaaldag-popup: pas vanaf 08:00, en 'Later' geldt voor de rest van de dag
  const incomeLaterKey = `geld_income_later_${todayStr()}`
  const [incomeDone, setIncomeDone] = useState(() => {
    try { return localStorage.getItem(incomeLaterKey) === '1' } catch { return false }
  })
  const postponeIncome = () => {
    setIncomeDone(true)
    try { localStorage.setItem(incomeLaterKey, '1') } catch {}
  }

  // Terug naar de app (ander apparaat kan intussen iets hebben ingevuld) → alles opnieuw ophalen
  useEffect(() => {
    let last = Date.now()
    const onVisible = () => {
      if (document.visibilityState !== 'visible' || Date.now() - last < 5000) return
      last = Date.now()
      refresh()
    }
    document.addEventListener('visibilitychange', onVisible)
    window.addEventListener('focus', onVisible)
    return () => {
      document.removeEventListener('visibilitychange', onVisible)
      window.removeEventListener('focus', onVisible)
    }
  }, [refresh])

  const saveExpense = async (data: ExpenseInput) => {
    if (editing) {
      await supabase.from('expenses').update(data).eq('id', editing.id)
      setEditing(null)
    } else {
      await supabase.from('expenses').insert({ ...data, user_id: userId })
    }
    setShowAdd(false)
    setShowPlanned(false)
    setAddCategory(undefined)
    refresh()
  }

  const openEdit = (exp: Expense) => { setEditing(exp); setShowAdd(true) }

  const handleAction = (action: GeldAction) => {
    setActionOpen(false)
    if (action === 'expense') { setEditing(null); setShowAdd(true) }
    if (action === 'planned') setShowPlanned(true)
    if (action === 'income') setShowIncome(true)
    if (action === 'savings') { setEditingSavings(null); setShowSavings(true) }
  }

  if (expensesLoading || configLoading) {
    return (
      <div ref={rootRef} className="h-full flex items-center justify-center" style={{ background: 'var(--bg-base)' }}>
        <Spinner />
      </div>
    )
  }

  const defaultDate = isCurrentMonth ? undefined : monthEndOf(selYear, selMonth)
  const minBalance = stats.minBalance

  const openDay = (iso: string) => { setUitgavenRange(null); setUitgavenDay(iso); setShowUitgaven(true) }

  return (
    <GeldWideContext.Provider value={wide}>
    <div ref={rootRef} className={`h-full relative overflow-hidden${wide ? ' geld-wide' : ''}`}
      style={{ background: 'radial-gradient(1100px 500px at 80% -10%, color-mix(in srgb, var(--accent) 7%, transparent), transparent 60%), radial-gradient(900px 500px at -10% 100%, rgba(52,211,153,0.04), transparent 55%), var(--c-bg)' }}>
      <div className="h-full overflow-y-auto" style={{ WebkitOverflowScrolling: 'touch' }}>
        <div className={wide ? 'max-w-[1500px] mx-auto px-7 pt-6 pb-10' : 'max-w-[480px] mx-auto px-4 pt-5'}
          style={wide ? undefined : { paddingBottom: 'calc(110px + env(safe-area-inset-bottom))' }}>
          {wide && <DesktopTabs onAdd={() => setActionOpen(true)} />}
          {activeTab === 'home' && (
            <HomeView stats={stats} isCurrentMonth={isCurrentMonth}
              remainingLoan={savings.remainingLoan} openLoansCount={savings.openLoans.length}
              onOpenBudget={() => setShowBudget(true)}
              onOpenAnalyse={() => setShowAnalyse(true)}
              onOpenInkomsten={() => setShowInkomsten(true)}
              onOpenUitgaven={() => setShowUitgaven(true)}
              onEdit={openEdit} onDelete={deleteExpense}
              bank={bank} onOpenBankInbox={() => setShowBankInbox(true)}
              onOpenWrapped={setWrappedYear}
              wide={wide} analyse={wide ? <AnalysePanel stats={stats} onOpenDay={openDay} title /> : undefined} />
          )}
          {activeTab === 'enveloppen' && (
            <EnveloppenView stats={stats} onOpenBudget={() => setShowBudget(true)} onOpenCategory={setEnvelopeCat} />
          )}
          {activeTab === 'jaar' && (
            <JaarView stats={stats} yearExpenses={yearExpenses} config={config} onOpenWrapped={setWrappedYear} />
          )}
        </div>
      </div>

      {!wide && <TabBar onAdd={() => setActionOpen(true)} onHome={onClose} />}

      {/* Sheets */}
      {wrappedYear && (
        <WrappedStory userId={userId} year={wrappedYear} categories={stats.allCategories} onClose={() => setWrappedYear(null)} />
      )}
      {actionOpen && <ActionSheet onClose={() => setActionOpen(false)} onAction={handleAction} />}
      {showBankInbox && <BankInboxSheet bank={bank} categories={stats.allCategories} onClose={() => setShowBankInbox(false)} />}
      {searchOpen && (
        <SearchSheet userId={userId} allCategories={stats.allCategories}
          onClose={() => setSearchOpen(false)} onEdit={openEdit} onDelete={deleteExpense} />
      )}
      {showAnalyse && (
        <AnalyseSheet stats={stats} onClose={() => setShowAnalyse(false)}
          onOpenDay={openDay} />
      )}
      {showInkomsten && (
        <InkomstenSheet stats={stats} savings={savings} userId={userId} isCurrentMonth={isCurrentMonth}
          onClose={() => setShowInkomsten(false)}
          onManageRecurring={() => setShowRecurring(true)}
          onEarlyIncome={src => setShowEarlyIncome(src)}
          onAddIncome={() => setShowIncome(true)}
          onEditSavings={exp => { setEditingSavings(exp); setShowSavings(true) }}
          onDelete={deleteExpense} />
      )}
      {showUitgaven && (
        <UitgavenSheet stats={stats} onClose={() => { setShowUitgaven(false); setUitgavenDay(null); setUitgavenRange(null) }}
          dayFilter={uitgavenDay} rangeFilter={uitgavenRange} onClearFilter={() => { setUitgavenDay(null); setUitgavenRange(null) }}
          onEdit={openEdit} onDelete={deleteExpense} onPlan={() => setShowPlanned(true)} />
      )}
      {envelopeCat && (
        <EnvelopeSheet catId={envelopeCat} stats={stats} prevExpenses={prevExpenses}
          onClose={() => setEnvelopeCat(null)}
          onEdit={openEdit} onDelete={deleteExpense}
          onAdd={() => { setEditing(null); setAddCategory(envelopeCat); setShowAdd(true) }}
          onOpenBudget={() => setShowBudget(true)} />
      )}

      {/* Modals */}
      {showAdd && (
        <ExpenseModal editing={editing} defaultDate={defaultDate} defaultCategory={addCategory} categories={stats.allCategories}
          onClose={() => { setShowAdd(false); setEditing(null); setAddCategory(undefined) }} onSave={saveExpense} />
      )}
      {showPlanned && (
        <ExpenseModal plannedMode defaultDate={defaultDate} categories={stats.allCategories}
          onClose={() => setShowPlanned(false)} onSave={saveExpense} />
      )}
      {showIncome && (
        <IncomeDayModal source={null}
          defaultDate={isCurrentMonth ? todayStr() : monthEndOf(selYear, selMonth)}
          adjustedBase={minBalance} savingsGoal={stats.savingsGoal}
          alreadySavedThisMonth={savings.alreadySavedThisMonth} totalLoanRemaining={savings.remainingLoan}
          userId={userId} bankBalance={bank.checkingBalance}
          onLater={() => setShowIncome(false)}
          onDone={() => { setShowIncome(false); refresh() }} />
      )}
      {showSavings && (
        <SavingsModal editing={editingSavings}
          onClose={() => { setShowSavings(false); setEditingSavings(null) }}
          onSave={async (data) => {
            if (editingSavings) {
              await supabase.from('expenses').update(data).eq('id', editingSavings.id)
              setEditingSavings(null)
              setShowSavings(false)
              refresh()
            } else {
              await supabase.from('expenses').insert({ ...data, user_id: userId })
              setShowSavings(false)
              refresh()
            }
          }} />
      )}
      {showBudget && (
        <BudgetModal config={config} year={selYear} month={selMonth} onClose={() => setShowBudget(false)}
          onSave={async (data) => { await saveBudget(data); setShowBudget(false) }} />
      )}
      {showRecurring && (
        <RecurringIncomeModal config={config} onClose={() => setShowRecurring(false)}
          onSave={saveRecurringIncome} />
      )}
      {showEarlyIncome && (
        <IncomeDayModal source={showEarlyIncome} defaultDate={todayStr()}
          adjustedBase={minBalance} savingsGoal={stats.savingsGoal}
          alreadySavedThisMonth={savings.alreadySavedThisMonth} totalLoanRemaining={savings.remainingLoan}
          userId={userId} bankBalance={bank.checkingBalance}
          onLater={() => setShowEarlyIncome(null)}
          onDone={() => { setShowEarlyIncome(null); refresh() }} />
      )}
      {pendingIncomeSource && !incomeDone && new Date().getHours() >= 8 && (
        <IncomeDayModal source={pendingIncomeSource}
          adjustedBase={minBalance} savingsGoal={stats.savingsGoal}
          alreadySavedThisMonth={savings.alreadySavedThisMonth} totalLoanRemaining={savings.remainingLoan}
          userId={userId} bankBalance={bank.checkingBalance}
          onLater={postponeIncome}
          onDone={async () => {
            setIncomeDone(true)
            await confirmIncomeToday(pendingIncomeSource.id)
          }} />
      )}

      <style>{`@keyframes geldSheetUp { from { transform: translateY(40px); opacity: 0; } to { transform: translateY(0); opacity: 1; } }
@keyframes geldSheetSide { from { transform: translateX(40px); opacity: 0; } to { transform: translateX(0); opacity: 1; } }`}</style>
    </div>
    </GeldWideContext.Provider>
  )
}
