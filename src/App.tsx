import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { Session, User } from '@supabase/supabase-js'
import Papa from 'papaparse'
import { strToU8, zipSync } from 'fflate'
import { PDFDocument, StandardFonts } from 'pdf-lib'
import {
  Activity, ArrowLeft, ArrowRight, BarChart3, BookOpen, Bookmark, Check,
  ChevronDown, CircleHelp, Clock3, Download, FileSpreadsheet, Flag, FlaskConical,
  GraduationCap, LayoutDashboard, LogOut, Menu, Pill, Play, Search, Settings2,
  ShieldCheck, Sparkles, Target, TimerReset, Upload, X,
} from 'lucide-react'
import { isSupabaseConfigured, supabase } from './lib/supabase'

type Pillar = 'pharmaceutics' | 'pharm_chemistry' | 'pharmacology' | 'pharmacognosy' | 'pharmacy_practice' | 'english' | 'quantitative' | 'analytical'
type Mode = 'full_mock' | 'daily_drill' | 'subject_focus' | 'mistake_vault' | 'bookmarked' | 'due_review'
type Question = { id: string; pillar: Pillar; subtopic: string; source_tag: string; difficulty: string; stem: string; options: string[] }
type TestResult = { session: any; breakdown: Record<string, { total: number; correct: number; percent: number }>; answers: any[] }
type View = 'overview' | 'practice' | 'notes' | 'analytics' | 'import' | 'admin'

const SECTIONS: { id: Pillar; label: string; short: string; count: number; color: string }[] = [
  { id: 'pharmaceutics', label: 'Pharmaceutics', short: 'PH', count: 14, color: '#d8a35d' },
  { id: 'pharm_chemistry', label: 'Pharmaceutical Chemistry', short: 'CH', count: 14, color: '#8b9ee8' },
  { id: 'pharmacology', label: 'Pharmacology & Therapeutics', short: 'PA', count: 14, color: '#62b9a1' },
  { id: 'pharmacognosy', label: 'Pharmacognosy', short: 'PG', count: 14, color: '#b08bd6' },
  { id: 'pharmacy_practice', label: 'Pharmacy Practice', short: 'PP', count: 14, color: '#d47f86' },
  { id: 'english', label: 'English / Verbal Reasoning', short: 'EN', count: 10, color: '#78a8d8' },
  { id: 'quantitative', label: 'Quantitative Reasoning', short: 'QR', count: 10, color: '#d6c36d' },
  { id: 'analytical', label: 'Analytical Reasoning', short: 'AR', count: 10, color: '#9caaa8' },
]
const FULL_BLUEPRINT = Object.fromEntries(SECTIONS.map(s => [s.id, s.count])) as Record<Pillar, number>
const DRILL_BLUEPRINT = Object.fromEntries(SECTIONS.map(s => [s.id, s.count === 14 ? 7 : 5])) as Record<Pillar, number>
const labels: Record<Mode, string> = {
  full_mock: 'Full NTS Mock', daily_drill: 'Daily Quick Drill', subject_focus: 'Subject Practice',
  mistake_vault: 'Wrong Answer Vault', bookmarked: 'Bookmarked Questions', due_review: 'Spaced Review Due',
}
const shuffle = <T,>(items: T[]) => [...items].sort(() => Math.random() - 0.5)
const fmtTime = (seconds: number) => `${Math.floor(seconds / 60).toString().padStart(2, '0')}:${(seconds % 60).toString().padStart(2, '0')}`
const pretty = (value: string) => value.replaceAll('_', ' ').replace(/\b\w/g, c => c.toUpperCase())

export default function App() {
  const [session, setSession] = useState<Session | null>(null)
  const [user, setUser] = useState<User | null>(null)
  const [authLoading, setAuthLoading] = useState(true)
  const [authMode, setAuthMode] = useState<'signin' | 'signup'>('signin')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [fullName, setFullName] = useState('')
  const [authError, setAuthError] = useState('')
  const [notice, setNotice] = useState('')
  const [view, setView] = useState<View>('overview')
  const [loading, setLoading] = useState(false)
  const [history, setHistory] = useState<any[]>([])
  const [profile, setProfile] = useState<any | null>(null)
  const [bookmarked, setBookmarked] = useState<Record<string, boolean>>({})
  const [ledger, setLedger] = useState<any[]>([])
  const [notes, setNotes] = useState<any[]>([])
  const [testQuestions, setTestQuestions] = useState<Question[]>([])
  const [testSessionId, setTestSessionId] = useState<string | null>(null)
  const [testMode, setTestMode] = useState<Mode>('full_mock')
  const [activeIndex, setActiveIndex] = useState(0)
  const [answers, setAnswers] = useState<Record<string, number>>({})
  const [marked, setMarked] = useState<Record<string, boolean>>({})
  const [secondsByQuestion, setSecondsByQuestion] = useState<Record<string, number>>({})
  const [timeLeft, setTimeLeft] = useState(7200)
  const [testStartedAt, setTestStartedAt] = useState<number | null>(null)
  const [result, setResult] = useState<TestResult | null>(null)
  const [selectedPillar, setSelectedPillar] = useState<Pillar>('pharmacology')
  const [noteSearch, setNoteSearch] = useState('')
  const [mobileNav, setMobileNav] = useState(false)
  const [importBusy, setImportBusy] = useState(false)
  const [importReport, setImportReport] = useState('')
  const [adminData, setAdminData] = useState<any | null>(null)
  const [adminLoading, setAdminLoading] = useState(false)
  const [selectedStudent, setSelectedStudent] = useState<string | null>(null)
  const [adminTab, setAdminTab] = useState<'overview' | 'students' | 'questions' | 'content' | 'security'>('overview')
  const isAdmin = user?.app_metadata?.role === 'admin'
  const submitLock = useRef(false)

  const refreshData = useCallback(async (currentUser: User) => {
    if (!supabase) return
    await supabase.from('profiles').upsert({
      id: currentUser.id, email: currentUser.email,
      full_name: currentUser.user_metadata?.full_name ?? null,
    }, { onConflict: 'id' })
    const [sessionsRes, ledgerRes, notesRes, profileRes] = await Promise.all([
      supabase.from('test_sessions').select('id,mode,status,total_questions,correct_answers,score_percent,duration_seconds,pillar_breakdown,started_at,completed_at').eq('user_id', currentUser.id).eq('status', 'completed').order('completed_at', { ascending: false }).limit(30),
      supabase.from('user_question_ledger').select('question_id,status,attempts_count,correct_count,is_bookmarked,next_review_at,last_attempted_at').eq('user_id', currentUser.id),
      supabase.from('revision_notes').select('id,pillar,subtopic,title,content_md,tags,source_reference').eq('is_published', true).order('pillar').order('title'),
      supabase.from('profiles').select('daily_streak,last_active_date').eq('id', currentUser.id).single(),
    ])
    if (sessionsRes.error) setNotice(sessionsRes.error.message)
    setHistory(sessionsRes.data ?? [])
    setLedger(ledgerRes.data ?? [])
    setNotes(notesRes.data ?? [])
    setProfile(profileRes.data ?? null)
  }, [])

  useEffect(() => {
    if (!supabase) { setAuthLoading(false); return }
    supabase.auth.getSession().then(({ data }) => {
      setSession(data.session)
      setUser(data.session?.user ?? null)
      if (data.session?.user?.app_metadata?.role === 'admin') { setView('admin'); setHistory([]); setLedger([]); setNotes([]); setProfile(null) }
      else if (data.session?.user) { setView('overview'); void refreshData(data.session.user) }
      setAuthLoading(false)
    })
    const { data: listener } = supabase.auth.onAuthStateChange((_event, nextSession) => {
      setSession(nextSession)
      setUser(nextSession?.user ?? null)
      if (nextSession?.user?.app_metadata?.role === 'admin') { setView('admin'); setAdminTab('overview'); setHistory([]); setLedger([]); setNotes([]); setProfile(null); setTestSessionId(null) }
      else if (nextSession?.user) { setView('overview'); void refreshData(nextSession.user) }
      else { setHistory([]); setLedger([]); setNotes([]); setProfile(null); setAdminData(null); setView('overview') }
    })
    return () => listener.subscription.unsubscribe()
  }, [refreshData])

  useEffect(() => {
    if (!testSessionId || result) return
    const timer = window.setInterval(() => setTimeLeft(value => Math.max(0, value - 1)), 1000)
    return () => window.clearInterval(timer)
  }, [testSessionId, result])

  useEffect(() => {
    if (!testSessionId || result) return
    const q = testQuestions[activeIndex]
    if (!q) return
    const timer = window.setInterval(() => setSecondsByQuestion(prev => ({ ...prev, [q.id]: (prev[q.id] ?? 0) + 1 })), 1000)
    return () => window.clearInterval(timer)
  }, [testSessionId, result, activeIndex, testQuestions])

  const finishTest = useCallback(async () => {
    if (!supabase || !testSessionId || submitLock.current || !user) return
    submitLock.current = true
    setLoading(true)
    try {
      const rows = testQuestions.map(q => ({
        session_id: testSessionId, question_id: q.id,
        selected_index: answers[q.id] ?? null,
        marked_for_review: Boolean(marked[q.id]),
        time_spent_seconds: secondsByQuestion[q.id] ?? 0,
        answered_at: answers[q.id] === undefined ? null : new Date().toISOString(),
      }))
      const { error: saveError } = await supabase.from('test_responses').upsert(rows, { onConflict: 'session_id,question_id' })
      if (saveError) throw saveError
      const duration = testStartedAt ? Math.max(0, Math.floor((Date.now() - testStartedAt) / 1000)) : 0
      const { error: durationError } = await supabase.from('test_sessions').update({ duration_seconds: duration }).eq('id', testSessionId).eq('user_id', user.id)
      if (durationError) throw durationError
      const { data, error } = await supabase.rpc('grade_test_session', { p_session_id: testSessionId })
      if (error) throw error
      setResult(data as TestResult)
      setNotice('Test submitted. Your score and explanations are now available.')
      await refreshData(user)
    } catch (error: any) {
      setNotice(error.message ?? 'Unable to submit this test. Your answers are still on this screen.')
      submitLock.current = false
    } finally { setLoading(false) }
  }, [answers, marked, refreshData, secondsByQuestion, testQuestions, testSessionId, testStartedAt, user])

  useEffect(() => {
    if (testSessionId && timeLeft === 0 && !result) void finishTest()
  }, [timeLeft, testSessionId, result, finishTest])

  useEffect(() => {
    if (!testSessionId || result) return
    const onKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null
      if (target && ['INPUT','TEXTAREA','SELECT'].includes(target.tagName)) return
      if (event.key === 'ArrowRight') { event.preventDefault(); setActiveIndex(v => Math.min(testQuestions.length - 1, v + 1)) }
      else if (event.key === 'ArrowLeft') { event.preventDefault(); setActiveIndex(v => Math.max(0, v - 1)) }
      else if (/^[1-4]$/.test(event.key) && testQuestions[activeIndex]) chooseAnswer(testQuestions[activeIndex].id, Number(event.key) - 1)
      else if (event.key.toLowerCase() === 'r') toggleMarked(testQuestions[activeIndex]?.id)
      else if (event.key.toLowerCase() === 'b') toggleBookmark(testQuestions[activeIndex]?.id)
      else if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) { event.preventDefault(); void finishTest() }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [testSessionId, result, activeIndex, testQuestions, answers, marked, bookmarked, secondsByQuestion, finishTest])

  async function authenticate(event: React.FormEvent) {
    event.preventDefault()
    if (!supabase) return
    setAuthError('')
    setLoading(true)
    const response = authMode === 'signup'
      ? await supabase.auth.signUp({ email, password, options: { data: { full_name: fullName } } })
      : await supabase.auth.signInWithPassword({ email, password })
    setLoading(false)
    if (response.error) setAuthError(response.error.message)
    else if (authMode === 'signup' && !response.data.session) setAuthError('Account created. Check your email to confirm the address, then sign in.')
  }

  async function startTest(mode: Mode, pillar?: Pillar) {
    if (isAdmin) { setNotice('The owner account is restricted to platform administration. Use your separate student account for preparation.'); return }
    if (!supabase || !user) return
    setLoading(true); setNotice(''); setResult(null); submitLock.current = false
    try {
      const [qRes, lRes] = await Promise.all([
        supabase.from('questions').select('id,pillar,subtopic,source_tag,difficulty,stem,options').eq('is_active', true).limit(2500),
        supabase.from('user_question_ledger').select('question_id,status,attempts_count,correct_count,is_bookmarked,next_review_at').eq('user_id', user.id),
      ])
      if (qRes.error) throw qRes.error
      if (lRes.error) throw lRes.error
      const pool = (qRes.data ?? []) as Question[]
      const userLedger = lRes.data ?? []
      const ledgerById = new Map(userLedger.map(row => [row.question_id, row]))
      let chosen: Question[] = []
      let blueprint: Record<string, number> = {}
      if (mode === 'mistake_vault' || mode === 'bookmarked' || mode === 'due_review') {
        const now = Date.now()
        const ids = new Set(userLedger.filter(row => mode === 'mistake_vault' ? row.status === 'needs_review' && Number(row.attempts_count ?? 0) > Number(row.correct_count ?? 0) : mode === 'bookmarked' ? row.is_bookmarked : (row.status === 'needs_review' || row.status === 'mastered') && row.next_review_at && new Date(row.next_review_at).getTime() <= now).map(row => row.question_id))
        chosen = shuffle(pool.filter(q => ids.has(q.id))).slice(0, 50)
      } else {
        blueprint = mode === 'full_mock' ? FULL_BLUEPRINT : mode === 'daily_drill' ? DRILL_BLUEPRINT : { [pillar ?? selectedPillar]: 20 }
        for (const section of SECTIONS) {
          const target = blueprint[section.id] ?? 0
          if (!target) continue
          const sectionPool = pool.filter(q => q.pillar === section.id)
          const unseen = sectionPool.filter(q => !ledgerById.has(q.id))
          const fallback = sectionPool.filter(q => ledgerById.has(q.id))
          const available = [...shuffle(unseen), ...shuffle(fallback)]
          chosen.push(...available.slice(0, target))
        }
      }
      if (chosen.length === 0) throw new Error('No questions are available for this mode yet. Add approved questions to the Supabase questions bank first.')
      if (mode === 'full_mock' && chosen.length !== 100) throw new Error(`Full mock requires 100 active questions. The bank currently supplies ${chosen.length} for the exact blueprint. Add the missing questions before starting a full mock.`)
      chosen = shuffle(chosen)
      const { data: created, error: createError } = await supabase.from('test_sessions').insert({
        user_id: user.id, mode, total_questions: chosen.length,
        blueprint_snapshot: blueprint,
      }).select('id').single()
      if (createError) throw createError
      setTestQuestions(chosen); setTestSessionId(created.id); setTestMode(mode)
      setBookmarked(Object.fromEntries(userLedger.map(row => [row.question_id, Boolean(row.is_bookmarked)])))
      setActiveIndex(0); setAnswers({}); setMarked({}); setSecondsByQuestion({})
      setTimeLeft(mode === 'full_mock' ? 7200 : Math.max(1800, chosen.length * 60))
      setTestStartedAt(Date.now()); setView('practice')
    } catch (error: any) { setNotice(error.message ?? 'Could not start test.') }
    finally { setLoading(false) }
  }

  async function saveCurrentResponse(questionId: string, selected?: number, review?: boolean) {
    if (!supabase || !testSessionId) return
    const nextAnswer = selected ?? answers[questionId] ?? null
    const nextMarked = review ?? Boolean(marked[questionId])
    const { error } = await supabase.from('test_responses').upsert({
      session_id: testSessionId, question_id: questionId, selected_index: nextAnswer,
      marked_for_review: nextMarked, time_spent_seconds: secondsByQuestion[questionId] ?? 0,
      answered_at: nextAnswer === null ? null : new Date().toISOString(),
    }, { onConflict: 'session_id,question_id' })
    if (error) setNotice(error.message)
  }

  function chooseAnswer(questionId: string, option: number) {
    setAnswers(prev => ({ ...prev, [questionId]: option }))
    void saveCurrentResponse(questionId, option)
  }
  function toggleMarked(questionId: string) {
    const next = !marked[questionId]
    setMarked(prev => ({ ...prev, [questionId]: next }))
    void saveCurrentResponse(questionId, undefined, next)
  }

  async function toggleBookmark(questionId: string) {
    if (!supabase || !user) return
    const next = !bookmarked[questionId]
    setBookmarked(prev => ({ ...prev, [questionId]: next }))
    const { error } = await supabase.from('user_question_ledger').upsert({
      user_id: user.id, question_id: questionId, is_bookmarked: next,
    }, { onConflict: 'user_id,question_id' })
    if (error) {
      setBookmarked(prev => ({ ...prev, [questionId]: !next }))
      setNotice(error.message)
    } else {
      setLedger(prev => {
        const found = prev.some(row => row.question_id === questionId)
        return found ? prev.map(row => row.question_id === questionId ? { ...row, is_bookmarked: next } : row)
          : [...prev, { question_id: questionId, is_bookmarked: next, status: 'unseen', attempts_count: 0, correct_count: 0 }]
      })
    }
  }

  const activeQuestion = testQuestions[activeIndex]
  const answeredCount = Object.keys(answers).length
  const markedCount = Object.values(marked).filter(Boolean).length
  const averageScore = history.length ? Math.round(history.reduce((sum, row) => sum + Number(row.score_percent ?? 0), 0) / history.length) : 0
  const totalSolved = ledger.reduce((sum, row) => sum + Number(row.attempts_count ?? 0), 0)
  const accuracy = ledger.reduce((sum, row) => sum + Number(row.correct_count ?? 0), 0)
  const accuracyRate = totalSolved ? Math.round((accuracy / totalSolved) * 100) : 0
  const dueReviewCount = ledger.filter(row => (row.status === 'needs_review' || row.status === 'mastered') && row.next_review_at && new Date(row.next_review_at).getTime() <= Date.now()).length
  const fullMocks = history.filter(row => row.mode === 'full_mock').slice(0, 5)
  const readiness = fullMocks.length >= 3 ? Math.round(fullMocks.reduce((sum, row) => sum + Number(row.score_percent ?? 0), 0) / fullMocks.length) : null
  const avgSecondsPerQuestion = history.length ? Math.round(history.reduce((sum, row) => sum + Number(row.duration_seconds ?? 0), 0) / Math.max(1, history.reduce((sum, row) => sum + Number(row.total_questions ?? 0), 0))) : 0
  const activityDays = useMemo(() => {
    const counts: Record<string, number> = {}
    history.forEach(row => { if (row.completed_at) { const day = new Date(row.completed_at).toLocaleDateString('en-CA'); counts[day] = (counts[day] ?? 0) + 1 } })
    return Array.from({ length: 28 }, (_, i) => { const d = new Date(); d.setDate(d.getDate() - (27 - i)); const key = d.toLocaleDateString('en-CA'); return { key, count: counts[key] ?? 0 } })
  }, [history])
  const filteredNotes = useMemo(() => notes.filter(note => `${note.title} ${note.subtopic} ${note.content_md}`.toLowerCase().includes(noteSearch.toLowerCase())), [notes, noteSearch])

  const loadAdminDashboard = useCallback(async () => {
    if (!supabase || !user || user.app_metadata?.role !== 'admin') return
    setAdminLoading(true)
    const [dashboard, questionsCount, content] = await Promise.all([
      supabase.rpc('admin_get_performance_dashboard'),
      supabase.from('questions').select('id', { count: 'exact', head: true }).eq('is_active', true),
      supabase.from('revision_notes').select('id,pillar,subtopic,title,tags,source_reference,is_published').eq('is_published', true).order('pillar').order('title'),
    ])
    if (dashboard.error) setNotice(dashboard.error.message)
    else setAdminData({
      ...dashboard.data,
      totals: { ...dashboard.data?.totals, active_questions: questionsCount.count ?? 0, published_notes: content.data?.length ?? 0 },
      content: content.data ?? [],
    })
    if (questionsCount.error) setNotice(questionsCount.error.message)
    if (content.error) setNotice(content.error.message)
    setAdminLoading(false)
  }, [user])

  useEffect(() => {
    if (view === 'admin' && isAdmin) void loadAdminDashboard()
  }, [view, isAdmin, loadAdminDashboard])

  async function handleImport(file?: File) {
    if (!supabase || !file) return
    const client = supabase
    setImportBusy(true); setImportReport('')
    Papa.parse<Record<string, string>>(file, {
      header: true, skipEmptyLines: true,
      complete: async ({ data, errors }) => {
        if (errors.length) { setImportReport(errors[0].message); setImportBusy(false); return }
        try {
          const payload = data.filter(row => row.stem?.trim()).map(row => ({
            ...row, options: [row.option_a, row.option_b, row.option_c, row.option_d],
            correct_index: Number(row.correct_index),
            option_explanations: row.option_explanations ? JSON.parse(row.option_explanations) : {},
          }))
          const { data: count, error } = await client.rpc('admin_import_questions', { p_questions: payload })
          if (error) throw error
          setImportReport(`Imported ${count} question(s). The RPC permits users with app_metadata.role = admin only.`)
        } catch (error: any) { setImportReport(error.message ?? 'Import failed.') }
        finally { setImportBusy(false) }
      },
    })
  }

  function downloadFile(blob: Blob, filename: string) {
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a'); a.href = url; a.download = filename; a.click()
    window.setTimeout(() => URL.revokeObjectURL(url), 1000)
  }

  function exportHistory() {
    const rows = [['Date','Mode','Questions','Correct','Score %','Duration (seconds)'], ...history.map(row => [row.completed_at, row.mode, row.total_questions, row.correct_answers, row.score_percent, row.duration_seconds])]
    const csv = rows.map(row => row.map(cell => `"${String(cell ?? '').replaceAll('"','""')}"`).join(',')).join('\n')
    downloadFile(new Blob([csv], { type: 'text/csv;charset=utf-8' }), 'nts-test-history.csv')
  }

  function makeXlsx(sheetName: string, rows: Array<Array<string | number | null | undefined>>) {
    const esc = (value: string) => value.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;').replaceAll("'","&apos;")
    const colName = (index: number) => {
      let n = index + 1, out = ''
      while (n > 0) { const rem = (n - 1) % 26; out = String.fromCharCode(65 + rem) + out; n = Math.floor((n - 1) / 26) }
      return out
    }
    const xmlRows = rows.map((row, ri) => {
      const cells = row.map((value, ci) => {
        const ref = `${colName(ci)}${ri + 1}`
        if (typeof value === 'number' && Number.isFinite(value)) return `<c r="${ref}"><v>${value}</v></c>`
        const text = value == null ? '' : String(value)
        return `<c r="${ref}" t="inlineStr"><is><t xml:space="preserve">${esc(text)}</t></is></c>`
      }).join('')
      return `<row r="${ri + 1}">${cells}</row>`
    }).join('')
    const maxCols = Math.max(1, ...rows.map(row => row.length))
    const safeName = sheetName.replace(/[\\/*?:\[\]]/g, ' ').slice(0,31) || 'Sheet1'
    const lastCell = `${colName(maxCols - 1)}${Math.max(1, rows.length)}`
    const files: Record<string, Uint8Array> = {
      '[Content_Types].xml': strToU8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/><Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/><Override PartName="/docProps/app.xml" ContentType="application/vnd.openxmlformats-officedocument.extended-properties+xml"/></Types>`),
      '_rels/.rels': strToU8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/><Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/extended-properties" Target="docProps/app.xml"/></Relationships>`),
      'xl/workbook.xml': strToU8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="${esc(safeName)}" sheetId="1" r:id="rId1"/></sheets></workbook>`),
      'xl/_rels/workbook.xml.rels': strToU8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`),
      'xl/styles.xml': strToU8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?><styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><fonts count="1"><font><sz val="11"/><name val="Calibri"/></font></fonts><fills count="1"><fill><patternFill patternType="none"/></fill></fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/></cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`),
      'xl/worksheets/sheet1.xml': strToU8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><dimension ref="A1:${lastCell}"/><sheetViews><sheetView workbookViewId="0"/></sheetViews><sheetFormatPr defaultRowHeight="18"/><sheetData>${xmlRows}</sheetData><autoFilter ref="A1:${lastCell}"/></worksheet>`),
      'docProps/core.xml': strToU8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?><cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:title>NTS Pharmacist Prep Export</dc:title><dc:creator>NTS Pharmacist Prep</dc:creator></cp:coreProperties>`),
      'docProps/app.xml': strToU8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/extended-properties" xmlns:vt="http://schemas.openxmlformats.org/officeDocument/2006/docPropsVTypes"><Application>NTS Pharmacist Prep</Application></Properties>`)
    }
    return zipSync(files, { level: 6 })
  }

  async function exportHistoryXlsx() {
    const rows: Array<Array<string | number | null | undefined>> = [['Date','Mode','Questions','Correct','Score %','Duration (seconds)']]
    history.forEach(row => rows.push([row.completed_at ? new Date(row.completed_at).toLocaleString() : '', labels[row.mode as Mode] ?? row.mode, row.total_questions, row.correct_answers, Number(row.score_percent ?? 0), row.duration_seconds]))
    const bytes = makeXlsx('Test history', rows)
    downloadFile(new Blob([bytes as BlobPart], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }), 'nts-test-history.xlsx')
  }

  async function exportHistoryPdf() {
    const pdf = await PDFDocument.create()
    const font = await pdf.embedFont(StandardFonts.Helvetica)
    let page = pdf.addPage([595,842]), y = 800
    const draw = (line: string, size = 10) => {
      if (y < 55) { page = pdf.addPage([595,842]); y = 800 }
      page.drawText(line.slice(0,105), { x: 42, y, size, font }); y -= size + 9
    }
    draw('NTS PHARMACIST PREP — TEST SCORECARDS', 15); y -= 8
    draw(`Generated: ${new Date().toLocaleString()}`)
    draw(`Current daily streak: ${profile?.daily_streak ?? 0} day(s)`)
    draw(`Readiness estimate: ${readiness === null ? 'Need at least 3 completed full mocks' : `${readiness}% (mean of recent ${fullMocks.length} full mocks)`}`)
    y -= 8
    history.forEach((row, i) => draw(`${i+1}. ${row.completed_at ? new Date(row.completed_at).toLocaleDateString() : '—'} | ${labels[row.mode as Mode] ?? row.mode} | ${row.correct_answers}/${row.total_questions} | ${Number(row.score_percent ?? 0).toFixed(1)}% | ${row.duration_seconds ?? 0}s`))
    const bytes = await pdf.save()
    downloadFile(new Blob([bytes], { type: 'application/pdf' }), 'nts-test-scorecards.pdf')
  }

  async function exportWrongAnswers(format: 'csv' | 'xlsx' | 'pdf') {
    if (!supabase) return
    setLoading(true)
    try {
      const { data, error } = await supabase.rpc('get_my_wrong_answers')
      if (error) throw error
      const wrong = (data ?? []) as any[]
      if (!wrong.length) { setNotice('There are no incorrect questions in your review vault.'); return }
      if (format === 'csv') {
        const rows = [['Question ID','Section','Subtopic','Question','Correct option','Explanation','Attempts','Next review','Bookmarked'], ...wrong.map(q => [q.question_id,pretty(q.pillar),q.subtopic,q.stem,String.fromCharCode(65+q.correct_index)+'. '+q.options?.[q.correct_index],q.explanation,q.attempts_count,q.next_review_at,q.is_bookmarked ? 'Yes' : 'No'])]
        const csv = rows.map(row => row.map(cell => `\"${String(cell ?? '').replaceAll('\"','\"\"')}\"`).join(',')).join('\\n')
        downloadFile(new Blob([csv], { type: 'text/csv;charset=utf-8' }), 'nts-wrong-answer-vault.csv')
      } else if (format === 'xlsx') {
        const rows: Array<Array<string | number | null | undefined>> = [['Question ID','Section','Subtopic','Question','Correct option','Explanation','Attempts','Next review','Bookmarked']]
        wrong.forEach(q => rows.push([q.question_id,pretty(q.pillar),q.subtopic,q.stem,String.fromCharCode(65+q.correct_index)+'. '+q.options?.[q.correct_index],q.explanation,q.attempts_count,q.next_review_at,q.is_bookmarked ? 'Yes' : 'No']))
        const bytes = makeXlsx('Wrong answers', rows)
        downloadFile(new Blob([bytes as BlobPart], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }), 'nts-wrong-answer-vault.xlsx')
      } else {
        const pdf = await PDFDocument.create(), font = await pdf.embedFont(StandardFonts.Helvetica)
        let page = pdf.addPage([595,842]), y = 800
        const draw = (line: string, size=9) => { if(y<55){page=pdf.addPage([595,842]);y=800} page.drawText(line.slice(0,105),{x:42,y,size,font});y-=size+8 }
        draw('NTS PHARMACIST PREP — WRONG ANSWER VAULT',14); y-=8
        wrong.forEach((q,i)=>{draw(`${i+1}. ${pretty(q.pillar)} | ${q.subtopic}`,10);draw(q.stem);draw(`Correct: ${String.fromCharCode(65+q.correct_index)}. ${q.options?.[q.correct_index]}`);draw(`Why: ${q.explanation}`);y-=7})
        const bytes=await pdf.save()
        downloadFile(new Blob([bytes],{type:'application/pdf'}),'nts-wrong-answer-vault.pdf')
      }
    } catch (error: any) { setNotice(error.message ?? 'Export failed.') }
    finally { setLoading(false) }
  }

  if (authLoading) return <div className="center-screen"><div className="spinner" />Loading your study space…</div>
  if (!isSupabaseConfigured || !supabase) return <div className="config-screen"><div className="config-card"><div className="brand-mark"><GraduationCap /></div><p className="eyebrow">NTS PHARMACIST PREPARATION</p><h1>Connect your study workspace</h1><p>The application scaffold is ready. Add your Supabase project URL and publishable (or legacy anon) key to a local <code>.env</code> file to enable authentication and data access.</p><pre>VITE_SUPABASE_URL=https://jcqrnleaifhkbgkkpsxu.supabase.co<br/>VITE_SUPABASE_ANON_KEY=your_publishable_key</pre><p className="muted">Never place a service_role or secret key in frontend environment variables.</p></div></div>
  if (!session || !user) return <div className="auth-screen"><div className="auth-aside"><div className="brand-lockup"><span className="brand-mark"><GraduationCap /></span><span>NTS <b>PHARMACIST PREP</b></span></div><div className="auth-copy"><p className="eyebrow">PREPARE WITH PURPOSE</p><h1>Turn your preparation into measurable progress.</h1><p>A structured Pharm-D practice environment built around the 100-MCQ NTS blueprint.</p><div className="auth-stat-row"><div><strong>100</strong><span>MCQs per mock</span></div><div><strong>120</strong><span>Minutes</span></div><div><strong>08</strong><span>Exam sections</span></div></div></div><p className="auth-foot">Your practice history stays linked to your account.</p></div><div className="auth-panel"><form className="auth-card" onSubmit={authenticate}><p className="eyebrow">{authMode === 'signin' ? 'WELCOME BACK' : 'CREATE YOUR ACCOUNT'}</p><h2>{authMode === 'signin' ? 'Sign in to continue' : 'Create your study account'}</h2><p className="muted">Use your email and password to access your saved tests and progress.</p>{authMode === 'signup' && <label>Full name<input value={fullName} onChange={e => setFullName(e.target.value)} required placeholder="Your full name" /></label>}<label>Email address<input type="email" value={email} onChange={e => setEmail(e.target.value)} required placeholder="name@example.com" /></label><label>Password<input type="password" value={password} onChange={e => setPassword(e.target.value)} minLength={6} required placeholder="At least 6 characters" /></label>{authError && <div className="alert">{authError}</div>}<button className="primary-btn full" disabled={loading}>{loading ? 'Please wait…' : authMode === 'signin' ? 'Sign in' : 'Create account'} <ArrowRight size={17} /></button><p className="switch-auth">{authMode === 'signin' ? 'New to the portal?' : 'Already registered?'} <button type="button" onClick={() => { setAuthMode(authMode === 'signin' ? 'signup' : 'signin'); setAuthError('') }}>{authMode === 'signin' ? 'Create an account' : 'Sign in'}</button></p></form></div></div>

  const adminStudents: any[] = adminData?.students ?? []
  const activeStudent = adminStudents.find((student: any) => student.id === selectedStudent)
  const adminTotals = adminData?.totals ?? {}

  if (isAdmin && user) {
    const adminNav = [
      { id: 'overview' as const, label: 'Command centre', icon: LayoutDashboard },
      { id: 'students' as const, label: 'Students & results', icon: GraduationCap },
      { id: 'questions' as const, label: 'Question bank', icon: Upload },
      { id: 'content' as const, label: 'Content library', icon: BookOpen },
      { id: 'security' as const, label: 'Owner access', icon: ShieldCheck },
    ]
    const adminTitle = adminNav.find(item => item.id === adminTab)?.label ?? 'Command centre'
    const contentRows: any[] = adminData?.content ?? []
    return <div className="admin-shell">
      <aside className={mobileNav ? 'admin-sidebar open' : 'admin-sidebar'}>
        <div className="admin-brand"><span className="admin-brand-mark"><ShieldCheck /></span><div><b>NTS CONTROL</b><small>PLATFORM OWNER CONSOLE</small></div></div>
        <div className="admin-side-label">ADMINISTRATION</div>
        <nav className="admin-nav">{adminNav.map(item => <button key={item.id} className={adminTab === item.id ? 'admin-nav-item active' : 'admin-nav-item'} onClick={() => { setAdminTab(item.id); setMobileNav(false); setSelectedStudent(null) }}><item.icon size={18}/>{item.label}</button>)}</nav>
        <div className="admin-sidebar-bottom"><div className="admin-identity"><div className="admin-avatar">A</div><div><b>Platform Owner</b><span>{user.email}</span></div></div><button className="admin-signout" onClick={() => void supabase?.auth.signOut()}><LogOut size={17}/> Sign out</button></div>
      </aside>
      <div className="admin-main">
        <header className="admin-topbar"><button className="icon-btn admin-mobile-menu" onClick={() => setMobileNav(v => !v)}><Menu/></button><div><span>PLATFORM MANAGEMENT /</span><b>{adminTitle}</b></div><div className="admin-top-actions"><span className="admin-role-pill"><ShieldCheck size={14}/> OWNER ACCESS</span><button className="secondary-btn" onClick={() => void loadAdminDashboard()} disabled={adminLoading}><Activity size={15}/>{adminLoading ? 'Refreshing…' : 'Refresh'}</button></div></header>
        {notice && <div className="notice"><span>{notice}</span><button onClick={() => setNotice('')}><X size={15}/></button></div>}
        <main className="admin-content">
          {adminTab === 'overview' && <>
            <div className="admin-welcome"><div><p className="eyebrow">OWNER COMMAND CENTRE</p><h1>Platform overview</h1><p>Monitor the NTS preparation portal, learner activity, assessment performance and learning resources.</p></div><span className="admin-live"><i/> LIVE DATA</span></div>
            <div className="admin-metric-grid">
              <div className="admin-metric"><span>Registered students</span><strong>{adminTotals.registered_students ?? '—'}</strong><small>Admin accounts excluded</small></div>
              <div className="admin-metric"><span>Active in last 7 days</span><strong>{adminTotals.active_last_7_days ?? '—'}</strong><small>Student accounts</small></div>
              <div className="admin-metric"><span>Completed assessments</span><strong>{adminTotals.completed_tests ?? '—'}</strong><small>All student test sessions</small></div>
              <div className="admin-metric"><span>Average test score</span><strong>{adminTotals.average_score ?? 0}%</strong><small>Platform-wide average</small></div>
              <div className="admin-metric"><span>Questions attempted</span><strong>{Number(adminTotals.questions_attempted ?? 0).toLocaleString()}</strong><small>Completed sessions</small></div>
              <div className="admin-metric"><span>Active question bank</span><strong>{adminTotals.active_questions ?? '—'}</strong><small>Published MCQs</small></div>
              <div className="admin-metric"><span>Published revision notes</span><strong>{adminTotals.published_notes ?? '—'}</strong><small>Content library</small></div>
            </div>
            <div className="admin-section-heading"><div><p className="eyebrow">LEARNER MONITORING</p><h2>Recent student activity</h2></div><button className="admin-link-btn" onClick={() => setAdminTab('students')}>Open student directory <ArrowRight size={15}/></button></div>
            <section className="admin-panel">{adminLoading ? <div className="empty-state">Loading platform data…</div> : adminStudents.length ? <div className="admin-table-wrap"><table className="admin-table"><thead><tr><th>Student</th><th>Completed tests</th><th>Average</th><th>Best</th><th>Last sign-in</th><th></th></tr></thead><tbody>{adminStudents.slice(0,8).map((student:any)=><tr key={student.id}><td><b>{student.full_name}</b><small>{student.email}</small></td><td>{student.completed_tests}</td><td><strong>{student.average_score}%</strong></td><td>{student.best_score}%</td><td>{student.last_sign_in_at ? new Date(student.last_sign_in_at).toLocaleDateString() : '—'}</td><td><button className="text-btn" onClick={()=>{setSelectedStudent(student.id);setAdminTab('students')}}>View report</button></td></tr>)}</tbody></table></div> : <div className="empty-state">No student accounts are registered yet.</div>}</section>
            <div className="admin-shortcuts"><button onClick={()=>setAdminTab('questions')}><Upload/><span><b>Manage question bank</b><small>Import and maintain MCQ inventory</small></span><ArrowRight/></button><button onClick={()=>setAdminTab('content')}><BookOpen/><span><b>Manage learning content</b><small>Review published notes and sources</small></span><ArrowRight/></button><button onClick={()=>setAdminTab('security')}><ShieldCheck/><span><b>Owner account & security</b><small>Review role and account separation</small></span><ArrowRight/></button></div>
          </>}
          {adminTab === 'students' && <><div className="admin-welcome"><div><p className="eyebrow">STUDENT MANAGEMENT</p><h1>Students & performance</h1><p>Review individual results, progress, subject accuracy and recent test history.</p></div></div>{activeStudent ? <><section className="admin-panel"><div className="admin-panel-heading"><div><h2>{activeStudent.full_name}</h2><p>{activeStudent.email} · Joined {new Date(activeStudent.created_at).toLocaleDateString()}</p></div><button className="secondary-btn" onClick={()=>setSelectedStudent(null)}>Back to directory</button></div><div className="admin-metric-grid compact"><div className="admin-metric"><span>Completed tests</span><strong>{activeStudent.completed_tests}</strong></div><div className="admin-metric"><span>Average score</span><strong>{activeStudent.average_score}%</strong></div><div className="admin-metric"><span>Best score</span><strong>{activeStudent.best_score}%</strong></div><div className="admin-metric"><span>Answer accuracy</span><strong>{activeStudent.questions_attempted ? Math.round(activeStudent.correct_answers*100/activeStudent.questions_attempted) : 0}%</strong></div><div className="admin-metric"><span>Daily streak</span><strong>{activeStudent.daily_streak} days</strong></div><div className="admin-metric"><span>Last test</span><strong>{activeStudent.last_test_at ? new Date(activeStudent.last_test_at).toLocaleDateString() : '—'}</strong></div></div><h3 className="admin-subheading">Subject-wise performance</h3><div className="admin-subject-grid">{Object.entries(activeStudent.subject_performance ?? {}).map(([key,value]:any)=><div className="admin-subject-row" key={key}><div><span>{pretty(key)}</span><b>{value.correct}/{value.attempted} · {value.accuracy}%</b></div><div className="progress-track"><span style={{width:`${value.accuracy}%`}}/></div></div>)}</div><h3 className="admin-subheading">Recent test history</h3>{activeStudent.recent_tests?.length ? <div className="admin-table-wrap"><table className="admin-table"><thead><tr><th>Assessment</th><th>Date</th><th>Questions</th><th>Correct</th><th>Score</th></tr></thead><tbody>{activeStudent.recent_tests.map((test:any)=><tr key={test.id}><td>{labels[test.mode as Mode] ?? pretty(test.mode)}</td><td>{new Date(test.completed_at).toLocaleDateString()}</td><td>{test.total_questions}</td><td>{test.correct_answers}</td><td><strong>{Math.round(Number(test.score_percent ?? 0))}%</strong></td></tr>)}</tbody></table></div> : <p className="muted">No completed tests yet.</p>}</section></> : <section className="admin-panel">{adminLoading ? <div className="empty-state">Loading student directory…</div> : adminStudents.length ? <div className="admin-table-wrap"><table className="admin-table"><thead><tr><th>Student</th><th>Joined</th><th>Tests</th><th>Average</th><th>Best</th><th>Questions</th><th>Last active</th><th></th></tr></thead><tbody>{adminStudents.map((student:any)=><tr key={student.id}><td><b>{student.full_name}</b><small>{student.email}</small></td><td>{new Date(student.created_at).toLocaleDateString()}</td><td>{student.completed_tests}</td><td><strong>{student.average_score}%</strong></td><td>{student.best_score}%</td><td>{student.questions_attempted}</td><td>{student.last_sign_in_at ? new Date(student.last_sign_in_at).toLocaleDateString() : '—'}</td><td><button className="text-btn" onClick={()=>setSelectedStudent(student.id)}>Details</button></td></tr>)}</tbody></table></div> : <div className="empty-state">No student accounts found.</div>}</section>}</>}
          {adminTab === 'questions' && <><div className="admin-welcome"><div><p className="eyebrow">ASSESSMENT CONTENT</p><h1>Question bank management</h1><p>Maintain the active MCQ inventory. Student accounts cannot access this administration area.</p></div></div><div className="admin-metric-grid compact"><div className="admin-metric"><span>Active MCQs</span><strong>{adminTotals.active_questions ?? '—'}</strong></div><div className="admin-metric"><span>Exam sections</span><strong>8</strong></div><div className="admin-metric"><span>Question format</span><strong>CSV</strong></div></div><section className="admin-panel admin-import-panel"><div className="admin-import-icon"><FileSpreadsheet/></div><h2>Bulk question import</h2><p>Upload a validated CSV. Correct answers remain in the protected private schema and the import RPC checks the trusted admin role.</p><div className="csv-schema"><code>id,pillar,subtopic,source_tag,difficulty,stem,option_a,option_b,option_c,option_d,correct_index,explanation,option_explanations,source_reference</code></div><div className="import-rules"><span><Check size={15}/> 8 approved subject identifiers</span><span><Check size={15}/> Source tags and provenance</span><span><ShieldCheck size={15}/> Protected answer keys</span></div><label className="upload-btn"><Upload size={17}/>{importBusy ? 'Importing…' : 'Choose CSV file'}<input type="file" accept=".csv,text/csv" disabled={importBusy} onChange={e=>void handleImport(e.target.files?.[0])}/></label>{importReport && <div className="alert">{importReport}</div>}</section></>}
          {adminTab === 'content' && <><div className="admin-welcome"><div><p className="eyebrow">LEARNING RESOURCES</p><h1>Content library</h1><p>Review published revision material and its provenance. This console does not include student study or practice screens.</p></div></div><div className="admin-metric-grid compact"><div className="admin-metric"><span>Published notes</span><strong>{contentRows.length}</strong></div><div className="admin-metric"><span>Subjects covered</span><strong>{new Set(contentRows.map(note=>note.pillar)).size}</strong></div></div><section className="admin-panel">{contentRows.length ? <div className="admin-table-wrap"><table className="admin-table"><thead><tr><th>Subject</th><th>Topic</th><th>Title</th><th>Tags</th><th>Source reference</th></tr></thead><tbody>{contentRows.map(note=><tr key={note.id}><td>{pretty(note.pillar)}</td><td>{note.subtopic}</td><td><b>{note.title}</b></td><td>{(note.tags ?? []).join(', ') || '—'}</td><td>{note.source_reference || '—'}</td></tr>)}</tbody></table></div> : <div className="empty-state">No published content is available.</div>}</section></>}
          {adminTab === 'security' && <><div className="admin-welcome"><div><p className="eyebrow">IDENTITY & ACCESS</p><h1>Owner access and account separation</h1><p>The owner identity is reserved for platform operations. Student preparation is performed only through the separate student login.</p></div></div><section className="admin-panel security-panel"><div className="security-check"><ShieldCheck/><div><b>Trusted administrator role verified</b><span>Supabase app_metadata.role = admin</span></div><strong>ACTIVE</strong></div><div className="security-account"><span>ADMIN ACCOUNT</span><b>{user.email}</b><small>Dedicated platform administration login</small></div><div className="security-account"><span>SEPARATE STUDENT ACCOUNT</span><b>qcopharmacy.mnhc@gmail.com</b><small>Used exclusively for personal NTS preparation and student progress</small></div><p className="muted">Admin role is controlled by trusted Supabase metadata. It cannot be self-assigned through the public profile or signup form. Admin sessions do not load personal test history, bookmarks, or student revision state.</p></section></>}
        </main>
        <footer className="admin-footer"><span>NTS PHARMACIST PREP · ADMINISTRATION CONSOLE</span><span>Restricted owner workspace</span></footer>
      </div>
    </div>
  }

  if (testSessionId && !result && activeQuestion) return <div className="exam-shell"><header className="exam-top"><button className="icon-btn" onClick={() => setNotice('Your current attempt remains saved. Submit it before leaving to receive a score.')}><ArrowLeft /></button><div><b>{labels[testMode]}</b><span>{testQuestions.length} questions · {testMode === 'full_mock' ? 'NTS full-paper format' : 'Practice session'}</span></div><div className={timeLeft < 300 ? 'timer urgent' : 'timer'}><Clock3 size={17} />{fmtTime(timeLeft)}</div><button className="primary-btn" onClick={() => void finishTest()} disabled={loading}>{loading ? 'Submitting…' : 'Submit test'}</button></header>{notice && <div className="notice exam-notice">{notice}</div>}<div className="exam-layout"><main className="question-area"><div className="question-meta"><span>{pretty(activeQuestion.pillar)}</span><span>{activeQuestion.difficulty}</span><span>{activeQuestion.source_tag === 'past_paper_pattern' ? 'Past-paper pattern' : pretty(activeQuestion.source_tag)}</span></div><div className="question-heading"><div><p className="eyebrow">QUESTION {activeIndex + 1} OF {testQuestions.length}</p><h1>{activeQuestion.stem}</h1></div><div className="question-actions"><button className={bookmarked[activeQuestion.id] ? 'mark-btn active' : 'mark-btn'} onClick={() => void toggleBookmark(activeQuestion.id)}><Bookmark size={15} /> {bookmarked[activeQuestion.id] ? 'Bookmarked' : 'Bookmark'}</button><button className={marked[activeQuestion.id] ? 'mark-btn active' : 'mark-btn'} onClick={() => toggleMarked(activeQuestion.id)}><Flag size={16} /> {marked[activeQuestion.id] ? 'Marked' : 'Mark for review'}</button></div></div><div className="options-list">{(activeQuestion.options ?? []).map((option, index) => <button key={index} className={answers[activeQuestion.id] === index ? 'option selected' : 'option'} onClick={() => chooseAnswer(activeQuestion.id, index)}><span className="option-letter">{String.fromCharCode(65 + index)}</span><span>{option}</span>{answers[activeQuestion.id] === index && <Check className="option-check" size={18} />}</button>)}</div><div className="exam-controls"><button className="secondary-btn" disabled={activeIndex === 0} onClick={() => setActiveIndex(v => v - 1)}><ArrowLeft size={16} /> Previous</button><div className="question-position">{activeIndex + 1} / {testQuestions.length}</div><button className="primary-btn" disabled={activeIndex === testQuestions.length - 1} onClick={() => setActiveIndex(v => v + 1)}>Next <ArrowRight size={16} /></button></div></main><aside className="question-palette"><div className="palette-head"><div><b>Question palette</b><span>Jump to any question</span></div><button className="icon-btn" onClick={() => setNotice('Palette status: green = answered, amber = review, outline = unanswered.')}><CircleHelp size={17} /></button></div><div className="palette-stats"><span><i className="dot answered" />{answeredCount} Answered</span><span><i className="dot review" />{markedCount} Review</span><span><i className="dot" />{testQuestions.length - answeredCount} Unanswered</span></div><div className="palette-grid">{testQuestions.map((q, index) => <button key={q.id} onClick={() => setActiveIndex(index)} className={`palette-item ${answers[q.id] !== undefined ? 'is-answered' : ''} ${marked[q.id] ? 'is-marked' : ''} ${activeIndex === index ? 'is-current' : ''}`}>{index + 1}</button>)}</div><div className="palette-bottom"><div><span>Completion</span><b>{Math.round((answeredCount / testQuestions.length) * 100)}%</b></div><p className="keyboard-hints">Keys: ←/→ navigate · 1–4 answer · R review · B bookmark · Ctrl+Enter submit</p><div className="progress-track"><span style={{ width: `${(answeredCount / testQuestions.length) * 100}%` }} /></div><button className="submit-outline" onClick={() => void finishTest()} disabled={loading}>Finish and submit</button></div></aside></div></div>

  if (result) return <div className="result-page"><header className="exam-top"><div className="brand-lockup"><span className="brand-mark"><GraduationCap /></span><span>NTS <b>PHARMACIST PREP</b></span></div><button className="primary-btn" onClick={() => { setTestSessionId(null); setResult(null); setView('overview'); setNotice('Result saved to your account history.'); }}>Back to dashboard <ArrowRight size={16} /></button></header><main className="result-content"><p className="eyebrow">TEST COMPLETED</p><h1>Your performance report</h1><div className="result-hero"><div className="score-ring" style={{ '--score': `${Number(result.session?.score_percent ?? 0)}%` } as React.CSSProperties}><div><strong>{Math.round(Number(result.session?.score_percent ?? 0))}%</strong><span>Overall score</span></div></div><div className="result-summary"><h2>{Number(result.session?.score_percent ?? 0) >= 80 ? 'Strong performance' : Number(result.session?.score_percent ?? 0) >= 60 ? 'Good progress' : 'Keep building your foundation'}</h2><p>{result.session?.correct_answers ?? 0} correct out of {result.session?.total_questions ?? testQuestions.length} questions. Review the explanations below and add weak areas to your revision cycle.</p><div className="result-metrics"><div><b>{result.session?.correct_answers ?? 0}</b><span>Correct</span></div><div><b>{result.session?.total_questions - result.session?.correct_answers}</b><span>Incorrect / blank</span></div><div><b>{fmtTime(result.session?.duration_seconds ?? 0)}</b><span>Time used</span></div></div></div></div><h2 className="section-title">Section performance</h2><div className="section-results">{SECTIONS.map(section => { const row = result.breakdown?.[section.id]; return <div className="section-result" key={section.id}><div><span>{section.label}</span><b>{row ? `${row.correct}/${row.total} · ${Math.round(row.percent)}%` : '—'}</b></div><div className="progress-track"><span style={{ width: `${row?.percent ?? 0}%`, background: section.color }} /></div></div> })}</div><h2 className="section-title">Answer review</h2><div className="review-list">{(result.answers ?? []).map((answer: any, index: number) => <article className="review-card" key={answer.question_id}><div className="review-top"><span>Q{index + 1} · {pretty(answer.pillar)}</span><span className={answer.selected_index === answer.correct_index ? 'correct-tag' : 'wrong-tag'}>{answer.selected_index === answer.correct_index ? 'Correct' : 'Review'}</span></div><h3>{answer.stem}</h3><p><b>Your answer:</b> {answer.selected_index == null ? 'Not answered' : `${String.fromCharCode(65 + answer.selected_index)}. ${answer.options?.[answer.selected_index] ?? ''}`}</p><p><b>Correct answer:</b> {String.fromCharCode(65 + answer.correct_index)}. {answer.options?.[answer.correct_index]}</p>{answer.explanation && <p className="explanation">{answer.explanation}</p>}{answer.option_explanations && <div className="distractors">{Object.entries(answer.option_explanations).map(([key, value]) => <p key={key}><b>{key.toUpperCase()}:</b> {String(value)}</p>)}</div>}</article>)}</div></main></div>

  return <div className="app-shell"><aside className={mobileNav ? 'sidebar open' : 'sidebar'}><div className="brand-lockup"><span className="brand-mark"><GraduationCap /></span><span>NTS <b>PHARMACIST PREP</b></span></div><div className="sidebar-label">WORKSPACE</div><nav>{([{ id: 'overview', label: 'Overview', icon: LayoutDashboard }, { id: 'practice', label: 'Test practice', icon: Target }, { id: 'notes', label: 'Revision notes', icon: BookOpen }, { id: 'analytics', label: 'Performance', icon: BarChart3 }, { id: 'import', label: 'Question import', icon: Upload }, ...(isAdmin ? [{ id: 'admin' as const, label: 'Admin dashboard', icon: ShieldCheck }] : [])] as const).map(item => <button key={item.id} className={view === item.id ? 'nav-item active' : 'nav-item'} onClick={() => { setView(item.id); setMobileNav(false); setTestSessionId(null); }}><item.icon size={18} />{item.label}</button>)}</nav><div className="sidebar-bottom"><div className="user-mini"><div className="avatar">{(user.user_metadata?.full_name ?? user.email ?? 'U').slice(0,1).toUpperCase()}</div><div><b>{user.user_metadata?.full_name ?? 'Student account'}</b><span>{user.email}</span></div></div><button className="nav-item logout" onClick={() => void supabase?.auth.signOut()}><LogOut size={17} /> Sign out</button></div></aside><div className="main-column"><header className="topbar"><button className="icon-btn mobile-menu" onClick={() => setMobileNav(v => !v)}><Menu /></button><div><span className="breadcrumb">NTS PREPARATION /</span><b>{view === 'admin' ? 'Platform administration' : view === 'overview' ? 'Overview' : view === 'practice' ? 'Test practice' : view === 'notes' ? 'Revision notes' : view === 'analytics' ? 'Performance' : 'Question import'}</b></div><div className="topbar-right"><span className="secure-pill"><ShieldCheck size={15} /> Synced workspace</span><div className="avatar">{(user.user_metadata?.full_name ?? user.email ?? 'U').slice(0,1).toUpperCase()}</div></div></header>{notice && <div className="notice"><span>{notice}</span><button onClick={() => setNotice('')}><X size={15} /></button></div>}<main className="page-content">
  {view === 'admin' && isAdmin && <><div className="page-heading"><div><p className="eyebrow">PLATFORM OWNER</p><h1>Admin performance dashboard</h1><p className="muted">Monitor registered learners, study activity and test performance. Student records remain private from other students.</p></div><button className="secondary-btn" onClick={() => void loadAdminDashboard()} disabled={adminLoading}><Activity size={15}/> {adminLoading ? 'Refreshing…' : 'Refresh data'}</button></div><div className="stat-grid"><div className="stat-card"><div className="stat-icon purple"><GraduationCap/></div><span>Registered accounts</span><strong>{adminTotals.registered_students ?? '—'}</strong></div><div className="stat-card"><div className="stat-icon green"><Activity/></div><span>Active in last 7 days</span><strong>{adminTotals.active_last_7_days ?? '—'}</strong></div><div className="stat-card"><div className="stat-icon amber"><BarChart3/></div><span>Completed tests</span><strong>{adminTotals.completed_tests ?? '—'}</strong></div><div className="stat-card"><div className="stat-icon blue"><Target/></div><span>Platform average score</span><strong>{adminTotals.average_score ?? 0}%</strong></div><div className="stat-card"><div className="stat-icon purple"><Check/></div><span>Questions attempted</span><strong>{Number(adminTotals.questions_attempted ?? 0).toLocaleString()}</strong></div></div><section className="panel recent-panel"><div className="panel-heading"><div><p className="eyebrow">LEARNER DIRECTORY</p><h2>Student performance</h2></div><span className="muted">{adminStudents.length} accounts</span></div>{adminLoading ? <div className="empty-state">Loading student performance…</div> : adminStudents.length ? <div className="admin-table-wrap"><table className="admin-table"><thead><tr><th>Student</th><th>Tests</th><th>Average</th><th>Best</th><th>Questions</th><th>Last active</th><th></th></tr></thead><tbody>{adminStudents.map((student:any)=><tr key={student.id}><td><b>{student.full_name}</b><small>{student.email}</small></td><td>{student.completed_tests}</td><td><strong>{student.average_score}%</strong></td><td>{student.best_score}%</td><td>{student.questions_attempted}</td><td>{student.last_sign_in_at ? new Date(student.last_sign_in_at).toLocaleDateString() : '—'}</td><td><button className="text-btn" onClick={()=>setSelectedStudent(selectedStudent===student.id?null:student.id)}>{selectedStudent===student.id?'Close':'Details'}</button></td></tr>)}</tbody></table></div> : <div className="empty-state"><b>No registered students yet</b><span>Student accounts will appear here after registration.</span></div>}</section>{activeStudent && <section className="panel recent-panel"><div className="panel-heading"><div><p className="eyebrow">INDIVIDUAL REPORT</p><h2>{activeStudent.full_name}</h2><p className="muted">{activeStudent.email} · Joined {new Date(activeStudent.created_at).toLocaleDateString()}</p></div><button className="secondary-btn" onClick={()=>setSelectedStudent(null)}>Close report</button></div><div className="stat-grid"><div className="stat-card"><span>Completed tests</span><strong>{activeStudent.completed_tests}</strong></div><div className="stat-card"><span>Average score</span><strong>{activeStudent.average_score}%</strong></div><div className="stat-card"><span>Best score</span><strong>{activeStudent.best_score}%</strong></div><div className="stat-card"><span>Answer accuracy</span><strong>{activeStudent.questions_attempted ? Math.round(activeStudent.correct_answers*100/activeStudent.questions_attempted) : 0}%</strong></div><div className="stat-card"><span>Daily streak</span><strong>{activeStudent.daily_streak} days</strong></div><div className="stat-card"><span>Last test</span><strong>{activeStudent.last_test_at ? new Date(activeStudent.last_test_at).toLocaleDateString() : '—'}</strong></div></div><h3 className="section-title">Subject-wise performance</h3><div className="section-results">{Object.entries(activeStudent.subject_performance ?? {}).map(([key,value]:any)=><div className="section-result" key={key}><div><span>{pretty(key)}</span><b>{value.correct}/{value.attempted} · {value.accuracy}%</b></div><div className="progress-track"><span style={{width:`${value.accuracy}%`}}/></div></div>)}</div><h3 className="section-title">Recent test history</h3>{activeStudent.recent_tests?.length ? <div className="history-table"><div className="history-head"><span>Test</span><span>Date</span><span>Questions</span><span>Score</span></div>{activeStudent.recent_tests.map((test:any)=><div className="history-row" key={test.id}><b>{labels[test.mode as Mode] ?? pretty(test.mode)}</b><span>{new Date(test.completed_at).toLocaleDateString()}</span><span>{test.total_questions}</span><strong>{Math.round(Number(test.score_percent ?? 0))}%</strong></div>)}</div>:<p className="muted">No completed tests yet.</p>}</section>}</>}
   {view === 'overview' && <><div className="welcome-row"><div><p className="eyebrow">YOUR STUDY WORKSPACE</p><h1>Good preparation starts with a plan.</h1><p className="muted">Build consistency, identify weak sections and get exam-ready one session at a time.</p></div><button className="primary-btn" onClick={() => setView('practice')}><Play size={16} /> Start a test</button></div><div className="stat-grid"><div className="stat-card"><div className="stat-icon purple"><Target /></div><span>Questions attempted</span><strong>{totalSolved.toLocaleString()}</strong><small>Across all sessions</small></div><div className="stat-card"><div className="stat-icon green"><Activity /></div><span>Lifetime accuracy</span><strong>{accuracyRate}%</strong><small>Correct answers / attempts</small></div><div className="stat-card"><div className="stat-icon amber"><BarChart3 /></div><span>Average mock score</span><strong>{averageScore}%</strong><small>{history.length} completed tests</small></div><div className="stat-card"><div className="stat-icon blue"><Bookmark /></div><span>Saved for revision</span><strong>{ledger.filter(row => row.is_bookmarked).length}</strong><small>Bookmarked questions</small></div><div className="stat-card"><div className="stat-icon amber"><Activity /></div><span>Daily study streak</span><strong>{profile?.daily_streak ?? 0} days</strong><small>Based on completed tests · Pakistan time</small></div></div><div className="content-grid"><section className="panel practice-panel"><div className="panel-heading"><div><p className="eyebrow">PRACTICE MODES</p><h2>Choose your next session</h2></div><Sparkles size={19} /></div><div className="mode-list"><button className="mode-card featured" onClick={() => void startTest('full_mock')} disabled={loading}><span className="mode-icon"><GraduationCap /></span><span className="mode-copy"><b>Full NTS Mock Test</b><small>100 MCQs · 120 minutes · exact exam blueprint</small></span><ArrowRight /></button><button className="mode-card" onClick={() => void startTest('daily_drill')} disabled={loading}><span className="mode-icon"><TimerReset /></span><span className="mode-copy"><b>Daily Quick Drill</b><small>50 MCQs · balanced across all 8 sections</small></span><ArrowRight /></button><button className="mode-card" onClick={() => { setView('practice'); }}><span className="mode-icon"><FlaskConical /></span><span className="mode-copy"><b>Subject-wise Practice</b><small>Focus on one section and strengthen concepts</small></span><ArrowRight /></button><button className="mode-card" onClick={() => void startTest('mistake_vault')}><span className="mode-icon"><CircleHelp /></span><span className="mode-copy"><b>Wrong Answer Vault</b><small>Revisit questions that need another attempt</small></span><ArrowRight /></button></div></section><section className="panel blueprint-panel"><div className="panel-heading"><div><p className="eyebrow">EXAM BLUEPRINT</p><h2>100-MCQ distribution</h2></div><span className="blueprint-total">100</span></div>{SECTIONS.map(section => <div className="blueprint-row" key={section.id}><span className="blueprint-dot" style={{ background: section.color }} /><span>{section.label}</span><b>{section.count}</b></div>)}<div className="blueprint-foot"><span>Pharm-D core</span><b>70 MCQs</b><span>Reasoning & English</span><b>30 MCQs</b></div></section></div><section className="panel recent-panel"><div className="panel-heading"><div><p className="eyebrow">RECENT ACTIVITY</p><h2>Your latest test sessions</h2></div><button className="text-btn" onClick={() => setView('analytics')}>View analytics <ArrowRight size={15} /></button></div>{history.length ? <div className="history-table"><div className="history-head"><span>Test</span><span>Date</span><span>Questions</span><span>Score</span></div>{history.slice(0,5).map(row => <div className="history-row" key={row.id}><b>{labels[row.mode as Mode] ?? pretty(row.mode)}</b><span>{new Date(row.completed_at).toLocaleDateString()}</span><span>{row.total_questions}</span><strong>{Math.round(Number(row.score_percent ?? 0))}%</strong></div>)}</div> : <div className="empty-state"><div className="empty-icon"><BarChart3 /></div><b>Your first result will appear here</b><span>Complete a test to start building your performance history.</span></div>}</section></>}

  {view === 'practice' && <><div className="page-heading"><div><p className="eyebrow">EXAM SIMULATOR</p><h1>Practice your way to mastery.</h1><p className="muted">Full-paper navigation, answer palette, timed sessions and post-test explanations.</p></div></div><div className="practice-tiles"><button className="practice-tile dark" onClick={() => void startTest('full_mock')}><span className="tile-icon"><GraduationCap /></span><b>Full NTS Mock</b><span>100 questions · 120 minutes</span><small>Exact eight-section blueprint</small><ArrowRight /></button><button className="practice-tile" onClick={() => void startTest('daily_drill')}><span className="tile-icon"><TimerReset /></span><b>Daily Quick Drill</b><span>50 questions · 8 sections</span><small>Balanced daily practice</small><ArrowRight /></button><button className="practice-tile" onClick={() => void startTest('mistake_vault')}><span className="tile-icon"><CircleHelp /></span><b>Wrong Answer Vault</b><span>{ledger.filter(row => row.status === 'needs_review' && Number(row.attempts_count ?? 0) > Number(row.correct_count ?? 0)).length} questions due for review</span><small>Reinforce difficult concepts</small><ArrowRight /></button><button className="practice-tile" onClick={() => void startTest('bookmarked')}><span className="tile-icon"><Bookmark /></span><b>Bookmarks</b><span>{ledger.filter(row => row.is_bookmarked).length} saved questions</span><small>Your personal high-yield bank</small><ArrowRight /></button><button className="practice-tile" onClick={() => void startTest('due_review')}><span className="tile-icon"><TimerReset /></span><b>Spaced Review Due</b><span>{dueReviewCount} questions due now</span><small>3 · 7 · 14 · 30-day review cycle</small><ArrowRight /></button></div><section className="panel subject-picker"><div className="panel-heading"><div><p className="eyebrow">FOCUSED LEARNING</p><h2>Subject-wise practice</h2></div><span className="muted">20 questions per session</span></div><div className="subject-grid">{SECTIONS.map(section => <button className={selectedPillar === section.id ? 'subject-card selected' : 'subject-card'} key={section.id} onClick={() => setSelectedPillar(section.id)}><span className="subject-bubble" style={{ background: section.color }}>{section.short}</span><span><b>{section.label}</b><small>{section.count} questions in full exam</small></span>{selectedPillar === section.id && <Check size={17} />}</button>)}</div><button className="primary-btn" onClick={() => void startTest('subject_focus', selectedPillar)} disabled={loading}>Start {SECTIONS.find(s => s.id === selectedPillar)?.label} practice <ArrowRight size={16} /></button></section></>}

  {view === 'notes' && <><div className="page-heading"><div><p className="eyebrow">REVISION HUB</p><h1>Topic-wise revision notes.</h1><p className="muted">Search concise notes by subject, topic or keyword.</p></div></div><div className="search-box"><Search size={18} /><input value={noteSearch} onChange={e => setNoteSearch(e.target.value)} placeholder="Search notes and topics…" /></div>{filteredNotes.length ? <div className="notes-grid">{filteredNotes.map(note => <article className="panel note-card" key={note.id}><span className="note-subject">{pretty(note.pillar)}</span><h2>{note.title}</h2><p className="muted">{note.subtopic}</p><div className="note-content">{note.content_md}</div><div className="tag-row">{(note.tags ?? []).map((tag: string) => <span key={tag}>{tag}</span>)}</div></article>)}</div> : <div className="panel empty-state notes-empty"><div className="empty-icon"><BookOpen /></div><b>{notes.length ? 'No matching notes' : 'Your revision hub is ready'}</b><span>{notes.length ? 'Try a different search term.' : 'Published revision notes will appear here once added to the Supabase revision_notes table.'}</span></div>}</>}

  {view === 'analytics' && <><div className="page-heading"><div><p className="eyebrow">PERFORMANCE INTELLIGENCE</p><h1>Measure what you improve.</h1><p className="muted">Your results, speed and question mastery in one place.</p></div><div className="export-actions"><button className="secondary-btn" onClick={exportHistory} disabled={!history.length}>CSV</button><button className="secondary-btn" onClick={() => void exportHistoryXlsx()} disabled={!history.length}>XLSX</button><button className="secondary-btn" onClick={() => void exportHistoryPdf()} disabled={!history.length}>Scorecard PDF</button><button className="secondary-btn" onClick={() => void exportWrongAnswers('csv')}>Wrong answers CSV</button><button className="secondary-btn" onClick={() => void exportWrongAnswers('xlsx')}>Wrong answers XLSX</button><button className="secondary-btn" onClick={() => void exportWrongAnswers('pdf')}>Wrong answers PDF</button></div></div><div className="stat-grid"><div className="stat-card"><div className="stat-icon purple"><Target /></div><span>Questions attempted</span><strong>{totalSolved}</strong></div><div className="stat-card"><div className="stat-icon green"><Activity /></div><span>Answer accuracy</span><strong>{accuracyRate}%</strong></div><div className="stat-card"><div className="stat-icon amber"><BarChart3 /></div><span>Average test score</span><strong>{averageScore}%</strong></div><div className="stat-card"><div className="stat-icon blue"><Bookmark /></div><span>Wrong / review items</span><strong>{ledger.filter(row => row.status === 'needs_review').length}</strong></div><div className="stat-card"><div className="stat-icon amber"><Target /></div><span>Readiness estimate</span><strong>{readiness === null ? '—' : `${readiness}%`}</strong><small>{readiness === null ? 'Complete 3 full mocks to estimate' : `Mean of ${fullMocks.length} recent full mocks`}</small></div><div className="stat-card"><div className="stat-icon green"><Clock3 /></div><span>Average time per question</span><strong>{avgSecondsPerQuestion}s</strong><small>Across recent completed sessions</small></div><div className="stat-card"><div className="stat-icon purple"><Activity /></div><span>Daily streak</span><strong>{profile?.daily_streak ?? 0} days</strong><small>Pakistan Standard Time</small></div></div><section className="panel recent-panel"><div className="panel-heading"><div><p className="eyebrow">STUDY CONSISTENCY</p><h2>Last 28 days</h2></div><span className="muted">Completed sessions per day</span></div><div className="activity-heatmap">{activityDays.map(day => <span key={day.key} title={`${day.key}: ${day.count} completed`} className={day.count===0?'heat-0':day.count===1?'heat-1':day.count===2?'heat-2':'heat-3'} />)}</div><div className="heatmap-legend"><span>Less</span><i className="heat-0"/><i className="heat-1"/><i className="heat-2"/><i className="heat-3"/><span>More</span></div></section><section className="panel recent-panel"><div className="panel-heading"><div><p className="eyebrow">MOCK HISTORY</p><h2>Completed test sessions</h2></div></div>{history.length ? <div className="history-table"><div className="history-head"><span>Test</span><span>Date</span><span>Questions</span><span>Score</span></div>{history.map(row => <div className="history-row" key={row.id}><b>{labels[row.mode as Mode] ?? pretty(row.mode)}</b><span>{new Date(row.completed_at).toLocaleDateString()}</span><span>{row.total_questions}</span><strong>{Math.round(Number(row.score_percent ?? 0))}%</strong></div>)}</div> : <div className="empty-state"><b>No completed tests yet</b><span>Your test history and readiness trend will build as you practise.</span></div>}</section></>}

  {view === 'import' && <><div className="page-heading"><div><p className="eyebrow">QUESTION BANK MANAGEMENT</p><h1>Import your MCQ bank.</h1><p className="muted">Bulk import is restricted by the database to accounts with the admin app-metadata role.</p></div></div><section className="panel import-panel"><div className="import-icon"><FileSpreadsheet /></div><h2>Upload a CSV file</h2><p className="muted">One question per row. Options must be supplied in separate columns; correct_index is zero-based (A = 0, B = 1, C = 2, D = 3).</p><div className="csv-schema"><code>id,pillar,subtopic,source_tag,difficulty,stem,option_a,option_b,option_c,option_d,correct_index,explanation,option_explanations,source_reference</code></div><div className="import-rules"><span><Check size={15} /> 8 approved subject identifiers</span><span><Check size={15} /> Source tags preserve provenance</span><span><ShieldCheck size={15} /> Correct answers stored in private schema</span></div><label className="upload-btn"><Upload size={17} />{importBusy ? 'Importing…' : 'Choose CSV file'}<input type="file" accept=".csv,text/csv" disabled={importBusy} onChange={e => void handleImport(e.target.files?.[0])} /></label>{importReport && <div className="alert">{importReport}</div>}</section></>}
</main><footer className="app-footer"><span>NTS Pharmacist Prep · Built around the 100-MCQ blueprint</span><span>Pakistan Standard Time (UTC+05:00)</span></footer></div></div>
}