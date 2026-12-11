import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { motion } from 'framer-motion';
import {
  ArrowRight,
  ArrowUpRight,
  ArrowDownRight,
  Bell,
  Building2,
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  CircleAlert,
  FileText,
  Hourglass,
  Inbox,
  Link2,
  LogIn,
  Moon,
  Percent,
  PlusCircle,
  Send,
  Users,
  Wallet,
  X,
} from 'lucide-react';
import { apiClient } from '../../lib/apiClient';
import { cn, formatCurrency } from '../../lib/utils';
import { houseLabel } from '../../lib/villaName';
import { Skeleton } from '../../components/ui/Skeleton';
import { useAuthStore } from '../../store/authStore';
import { useExtrasSummary } from '../extras/api';
import { useDashboard } from './useDashboard';

/* ───────────────────────────── Data ───────────────────────────── */

interface StayCard {
  id: string;
  guest: string;
  villa: { id: string; name: string; photo: string | null };
  checkIn: string | null;
  checkOut: string | null;
  nights: number | null;
  guests: number | null;
  invited: boolean;
}
interface Today {
  date: string;
  arrivals: StayCard[];
  departures: StayCard[];
  inHouse: StayCard[];
  upcoming: StayCard[];
  todo: { pendingRequests: number; overdueExtras: number; toInvite: number; draftStatements: number; statementsMonth: string };
}
interface Week {
  start: string;
  days: { date: string; arrivals: StayCard[]; departures: StayCard[]; inHouse: StayCard[] }[];
}
interface PeriodFigures {
  extrasDone: number;
  extrasTotal: number;
  extrasToConfirm: number;
  arrivals: number;
  nights: number;
}
interface Overview {
  occupancy: { label: string; rate: number | null; current?: boolean }[];
  week: PeriodFigures;
  month: PeriodFigures;
}
interface VillaRow {
  id: string;
  name: string;
  city: string;
  coverImage?: string | null;
  images?: string[];
  parentVillaId?: string | null;
  formulas?: { id: string }[];
}
interface Notice {
  id: string;
  title: string;
  body: string;
  isRead: boolean;
  createdAt: string;
}

const get = async <T,>(url: string) => {
  const r = await apiClient.get(url);
  return (r.data?.data ?? r.data) as T;
};

/* ───────────────────────────── Helpers ───────────────────────────── */

const ease = [0.22, 1, 0.36, 1] as const;
const rise = (i: number) => ({ initial: { opacity: 0, y: 10 }, animate: { opacity: 1, y: 0 }, transition: { delay: 0.04 * i, duration: 0.35, ease } });
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n > 1 ? many : one}`;
const utc = (iso: string) => new Date(`${iso}T00:00:00Z`);
const shortDay = (iso: string | null) => (iso ? utc(iso).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short', timeZone: 'UTC' }) : '—');
const DAY = 86_400_000;
const isoDay = (t: number) => new Date(t).toISOString().slice(0, 10);
const todayIso = () => {
  const n = new Date();
  return isoDay(Date.UTC(n.getFullYear(), n.getMonth(), n.getDate()));
};
const ago = (iso: string) => {
  const min = Math.round((Date.now() - new Date(iso).getTime()) / 60_000);
  if (min < 1) return 'à l’instant';
  if (min < 60) return `il y a ${min} min`;
  if (min < 48 * 60) return `il y a ${Math.round(min / 60)} h`;
  return `il y a ${Math.round(min / 1440)} j`;
};
const initials = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase())
    .join('');

/** A white rounded tile of the mosaic. */
function Tile({ className, children, delay = 0 }: { className?: string; children: React.ReactNode; delay?: number }) {
  return (
    <motion.section {...rise(delay)} className={cn('rounded-[28px] bg-surface p-5 sm:p-6', className)}>
      {children}
    </motion.section>
  );
}

function TileHead({ title, action }: { title: string; action?: React.ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-2">
      <h2 className="text-[19px] font-semibold tracking-[-0.01em] text-ink">{title}</h2>
      {action}
    </div>
  );
}

const roundIcon = 'w-8 h-8 rounded-full inline-flex items-center justify-center text-ink hover:bg-surface-2 transition-colors';

/* ───────────────────────────── Page ───────────────────────────── */

/** Home: a mosaic of what matters today — the day, the villas, the figures, the week, what is waiting. */
export function DashboardPage() {
  const user = useAuthStore((s) => s.user);
  const { data: dash, isLoading: loadingKpis } = useDashboard();
  const { data: summary } = useExtrasSummary();
  const { data: today } = useQuery({ queryKey: ['dashboard', 'today'], queryFn: () => get<Today>('/dashboard/today'), refetchInterval: 60_000 });
  const { data: overview } = useQuery({ queryKey: ['dashboard', 'overview'], queryFn: () => get<Overview>('/dashboard/overview'), refetchInterval: 5 * 60_000 });
  const { data: villasRaw } = useQuery({ queryKey: ['villas', 'home'], queryFn: () => get<VillaRow[] | { data: VillaRow[] }>('/villas?limit=100&isActive=true') });
  const { data: noticesRaw } = useQuery({ queryKey: ['notifications', 'home'], queryFn: () => get<{ items: Notice[] } | Notice[]>('/notifications?limit=6') });

  const [weekStart, setWeekStart] = useState<string | null>(null);
  const { data: week } = useQuery({
    queryKey: ['dashboard', 'week', weekStart],
    queryFn: () => get<Week>(`/dashboard/week${weekStart ? `?start=${weekStart}` : ''}`),
    placeholderData: (prev) => prev,
  });
  const [selected, setSelected] = useState(todayIso());
  const [statsPeriod, setStatsPeriod] = useState<'week' | 'month'>('week');
  const [sideTab, setSideTab] = useState<'todo' | 'news'>('todo');
  const [dismissed, setDismissed] = useState<string[]>([]);

  const k = dash?.kpis;
  const a = summary?.alerts;
  const villas = useMemo(() => {
    const list = Array.isArray(villasRaw) ? villasRaw : villasRaw?.data ?? [];
    return list.filter((v) => !v.parentVillaId);
  }, [villasRaw]);
  const notices = Array.isArray(noticesRaw) ? noticesRaw : noticesRaw?.items ?? [];
  const photoOf = (v: VillaRow) => v.coverImage || v.images?.[0] || null;
  const withPhotos = villas.filter(photoOf);

  const hour = new Date().getHours();
  const hello = hour >= 18 || hour < 5 ? 'Bonsoir' : 'Bonjour';
  const dateLine = new Date().toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' });

  // What is waiting, most urgent first (only what is not zero).
  const todo = [
    today && today.todo.pendingRequests > 0 && { icon: Inbox, label: 'Demandes de clients à confirmer', kind: 'Demandes', count: today.todo.pendingRequests, to: '/commandes' },
    today && today.todo.toInvite > 0 && { icon: Send, label: 'Clients à inviter (arrivent dans les 7 jours)', kind: 'Accueil clients', count: today.todo.toInvite, to: '/accueil' },
    today && today.todo.overdueExtras > 0 && { icon: Hourglass, label: 'Extras passés à clôturer', kind: 'Extras', count: today.todo.overdueExtras, to: '/extras/saisie?stays=all' },
    a && a.pendingSettlements > 0 && { icon: Wallet, label: 'Règlements à valider', kind: 'Règlements', count: a.pendingSettlements, to: '/extras/reglements?status=PENDING' },
    a && a.incompleteExtras > 0 && { icon: CircleAlert, label: 'Extras à compléter (prix, coût, date…)', kind: 'Extras', count: a.incompleteExtras, to: '/extras/saisie?incomplete=true' },
    a && a.settingsToCheck > 0 && { icon: Percent, label: 'Taux de commission à renseigner', kind: 'Réglages', count: a.settingsToCheck, to: '/extras/reglages?section=commissions' },
    today && today.todo.draftStatements > 0 && { icon: FileText, label: 'Relevés propriétaires à envoyer', kind: 'Relevés', count: today.todo.draftStatements, to: '/releves' },
  ].filter(Boolean) as { icon: React.ElementType; label: string; kind: string; count: number; to: string }[];

  // The next guest to welcome (today, then the coming days), one at a time.
  const nextGuests = [...(today?.arrivals ?? []), ...(today?.upcoming ?? [])].filter((s) => !dismissed.includes(s.id));
  const next = nextGuests[0];

  // Revenue split (accommodation / extras) for the bar.
  const acc = k?.accommodationRevenue ?? 0;
  const ext = k?.extrasRevenue ?? 0;
  const total = acc + ext;
  const share = (n: number) => (total > 0 ? Math.round((n / total) * 100) : 0);

  const figures = overview?.[statsPeriod];
  const occ = overview?.occupancy?.length ? overview.occupancy : k ? [{ label: 'ce soir', rate: k.occupancyRate / 100, current: true }] : [];
  const occCurrent = occ.find((o) => o.current);
  const occBase = occ[0];
  const occDelta = occCurrent?.rate != null && occBase && occBase !== occCurrent && occBase.rate != null ? Math.round((occCurrent.rate - occBase.rate) * 100) : null;

  const day = week?.days.find((d) => d.date === selected);
  const dayCards = day
    ? [
        ...day.arrivals.map((s) => ({ s, kind: 'Arrivée' as const })),
        ...day.departures.map((s) => ({ s, kind: 'Départ' as const })),
        ...day.inHouse.map((s) => ({ s, kind: 'En cours' as const })),
      ]
    : [];
  const weekTitle = week ? utc(week.days[3].date).toLocaleDateString('fr-FR', { month: 'long', year: 'numeric', timeZone: 'UTC' }) : '';
  const moveWeek = (n: number) => {
    const base = week ? utc(week.start).getTime() : Date.now();
    const start = isoDay(base + n * 7 * DAY);
    setWeekStart(start);
    setSelected(start);
  };

  return (
    <div className="max-w-[1480px] grid gap-5 xl:grid-cols-[minmax(0,1fr)_380px]">
      {/* ── Left: the mosaic ── */}
      <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-6 content-start min-w-0">
        {/* Banner: the day, with a villa */}
        <motion.section {...rise(0)} className="relative overflow-hidden rounded-[28px] bg-sand sm:col-span-2 lg:col-span-6 min-h-[188px]">
          {withPhotos[0] && (
            <img
              src={photoOf(withPhotos[0])!}
              alt=""
              className="absolute inset-y-0 right-0 w-[48%] h-full object-cover [mask-image:linear-gradient(to_right,transparent,black_38%)] [-webkit-mask-image:linear-gradient(to_right,transparent,black_38%)]"
            />
          )}
          <div className="relative p-6 sm:p-8 sm:max-w-[60%]">
            <h1 className="text-[28px] sm:text-[34px] leading-[1.08] font-semibold tracking-[-0.03em] text-ink">
              {hello}, {user?.firstName}
            </h1>
            <p className="mt-2.5 text-[15px] leading-relaxed text-ink-soft first-letter:uppercase">
              {dateLine}
              {today && (
                <>
                  {' · '}
                  {plural(today.arrivals.length, 'arrivée')} et {plural(today.departures.length, 'départ')} aujourd’hui
                  {today.todo.toInvite > 0 ? `, ${plural(today.todo.toInvite, 'client')} à inviter` : ''}.
                </>
              )}
            </p>
            <Link to="/reservations?new=1" className="mt-5 inline-flex items-center gap-2 h-11 pl-4 pr-5 rounded-full bg-ink text-surface text-[14.5px] font-semibold hover:opacity-90 transition-opacity">
              <PlusCircle size={18} /> Nouvelle réservation
            </Link>
          </div>
        </motion.section>

        {/* Villas, as the team's faces in the reference */}
        <Tile delay={1} className="lg:col-span-3">
          <TileHead
            title="Villas"
            action={
              <Link to="/villas" className={roundIcon} aria-label="Toutes les villas">
                <PlusCircle size={18} />
              </Link>
            }
          />
          <div className="mt-4 max-h-[196px] overflow-y-auto pr-1 grid grid-cols-3 gap-x-3 gap-y-4">
            {villas.length === 0
              ? Array.from({ length: 3 }).map((_, i) => <Skeleton key={i} className="w-16 h-16 rounded-full mx-auto" />)
              : villas.map((v) => (
                  <Link key={v.id} to={`/villas/${v.id}`} className="group flex flex-col items-center text-center">
                    <span className="w-16 h-16 rounded-full overflow-hidden bg-surface-2 ring-2 ring-surface group-hover:ring-sand transition-shadow flex items-center justify-center">
                      {photoOf(v) ? <img src={photoOf(v)!} alt="" loading="lazy" className="w-full h-full object-cover" /> : <Building2 size={22} className="text-line-strong" />}
                    </span>
                    <span className="mt-2 text-[13px] leading-tight font-medium text-ink line-clamp-2">{houseLabel(v.name, !!v.formulas?.length)}</span>
                  </Link>
                ))}
          </div>
        </Tile>

        {/* Revenue of the month */}
        <Tile delay={2} className="lg:col-span-2">
          <TileHead
            title="Chiffre d’affaires"
            action={
              <Link to="/finances" className={roundIcon} aria-label="Ouvrir Finances">
                <ArrowRight size={17} />
              </Link>
            }
          />
          {loadingKpis || !k ? (
            <Skeleton className="mt-6 h-24 rounded-2xl" />
          ) : (
            <>
              <p className="mt-4 font-display text-[34px] leading-none font-semibold tracking-[-0.03em] text-ink tabular">{formatCurrency(Math.round(k.totalRevenue), k.revenueCurrency ?? 'MAD')}</p>
              <p className="mt-1.5 text-[12.5px] text-muted">
                Ce mois-ci
                {k.revenueChange !== 0 && (
                  <span className={cn('ml-1.5 inline-flex items-center gap-0.5 font-semibold', k.revenueChange > 0 ? 'text-success' : 'text-danger')}>
                    {k.revenueChange > 0 ? <ArrowUpRight size={12} /> : <ArrowDownRight size={12} />}
                    {k.revenueChange > 0 ? '+' : ''}
                    {k.revenueChange} %
                  </span>
                )}
                {k.revenueChange !== 0 && <> vs {k.previousMonth ?? 'mois dernier'}</>}
              </p>
              {
                <div className="mt-5">
                  <div className="flex gap-[3px] h-2.5" role="img" aria-label={`Hébergement ${share(acc)} %, extras ${share(ext)} %`}>
                    {total === 0 && <span className="flex-1 rounded-full bg-surface-2" />}
                    {acc > 0 && <span className="rounded-full bg-ink" style={{ flexGrow: acc }} />}
                    {ext > 0 && <span className="rounded-full bg-primary/60" style={{ flexGrow: ext }} />}
                  </div>
                  <div className="mt-2.5 flex flex-wrap gap-x-4 gap-y-1 text-[12px] text-ink-soft">
                    <span className="inline-flex items-center gap-1.5">
                      <span className="w-2 h-2 rounded-full bg-ink" /> Hébergement {share(acc)} %
                    </span>
                    <span className="inline-flex items-center gap-1.5">
                      <span className="w-2 h-2 rounded-full bg-primary/60" /> Extras {share(ext)} %
                    </span>
                  </div>
                </div>
              }
            </>
          )}
        </Tile>

        {/* Occupancy: this month, the month before, the same month last year */}
        <Tile delay={3} className="lg:col-span-1 flex flex-col">
          <Link to="/performance" className="text-[14px] font-medium text-ink-soft hover:text-ink">
            Occupation
          </Link>
          <div className="mt-3 flex-1 min-h-[132px] flex items-end justify-center gap-2" role="img" aria-label={occ.map((o) => `${o.label} : ${o.rate == null ? '—' : Math.round(o.rate * 100)} %`).join(', ')}>
            {occ.map((o) => (
              <div key={o.label} className="flex flex-col items-center gap-1.5 h-full justify-end">
                {/* The month's rate sits on its bar, as the "+56 %" of the reference */}
                {o.current && (
                  <span className="h-6 px-2 rounded-full bg-ink text-surface text-[11px] font-semibold inline-flex items-center whitespace-nowrap tabular">
                    {o.rate == null ? '—' : `${Math.round(o.rate * 100)} %`}
                  </span>
                )}
                <span
                  className={cn('w-7 rounded-2xl', o.current ? 'bg-primary/55' : 'bg-peach')}
                  style={{ height: `${Math.max(8, Math.round((o.rate ?? 0) * 78))}%` }}
                  title={`${o.label} : ${o.rate == null ? '—' : Math.round(o.rate * 100)} %`}
                />
                <span className="text-[10.5px] text-muted whitespace-nowrap">{o.label}</span>
              </div>
            ))}
          </div>
          {occDelta != null && (
            <p className={cn('mt-2 text-[11.5px] font-semibold text-center', occDelta >= 0 ? 'text-success' : 'text-danger')}>
              {occDelta >= 0 ? '+' : ''}
              {occDelta} pts vs N-1
            </p>
          )}
        </Tile>

        {/* Statistics of the week / month */}
        <Tile delay={4} className="sm:col-span-2 lg:col-span-3">
          <TileHead
            title="Statistiques"
            action={
              <div className="inline-flex rounded-full bg-surface-2 p-0.5" role="tablist" aria-label="Période">
                {(['week', 'month'] as const).map((p) => (
                  <button
                    key={p}
                    type="button"
                    role="tab"
                    aria-selected={statsPeriod === p}
                    onClick={() => setStatsPeriod(p)}
                    className={cn('h-7 px-3 rounded-full text-[12.5px] font-semibold transition-colors', statsPeriod === p ? 'bg-ink text-surface' : 'text-ink-soft hover:text-ink')}
                  >
                    {p === 'week' ? 'Semaine' : 'Mois'}
                  </button>
                ))}
              </div>
            }
          />
          {!figures ? (
            <Skeleton className="mt-6 h-40 rounded-2xl" />
          ) : (
            <>
              <p className="mt-5 flex items-baseline gap-3 text-ink">
                <span className="font-display text-[46px] leading-none font-semibold tracking-[-0.04em] tabular">{figures.extrasDone}</span>
                <span className="w-px h-9 bg-line-strong self-center" aria-hidden />
                <span className="font-display text-[46px] leading-none font-semibold tracking-[-0.04em] tabular">{figures.extrasTotal}</span>
                <span className="text-[13px] text-muted leading-snug">
                  extras réalisés
                  <br />
                  {statsPeriod === 'week' ? 'cette semaine' : 'ce mois-ci'}
                </span>
              </p>
              <div className="mt-5 grid grid-cols-2 gap-3">
                {(
                  [
                    [LogIn, figures.arrivals, figures.arrivals > 1 ? 'arrivées' : 'arrivée', '/reservations'],
                    [Moon, figures.nights, figures.nights > 1 ? 'nuits réservées' : 'nuit réservée', '/performance'],
                  ] as const
                ).map(([Icon, n, label, to]) => (
                  <Link key={to} to={to} className="rounded-2xl bg-canvas px-4 py-5 text-center hover:bg-surface-2 transition-colors">
                    <Icon size={30} strokeWidth={1.4} className="mx-auto text-ink" />
                    <p className="mt-3 font-display text-[24px] leading-none font-semibold text-ink tabular">{n}</p>
                    <p className="mt-1.5 text-[13px] text-ink-soft">{label}</p>
                  </Link>
                ))}
              </div>
              {figures.extrasToConfirm > 0 && (
                <Link to="/commandes" className="mt-3 block text-[12.5px] font-semibold text-accent hover:underline">
                  {plural(figures.extrasToConfirm, 'extra')} à confirmer →
                </Link>
              )}
            </>
          )}
        </Tile>

        <div className="grid gap-5 content-start sm:col-span-2 lg:col-span-3">
          {/* The next guest, as the reminder card of the reference */}
          <motion.section {...rise(5)} className="rounded-[28px] bg-rail px-5 py-7 flex items-center justify-center min-h-[128px]">
            {next ? (
              <div className="relative w-full max-w-[360px]">
                <span aria-hidden className="absolute inset-x-6 -bottom-3 h-full rounded-2xl bg-white/40" />
                <span aria-hidden className="absolute inset-x-3 -bottom-1.5 h-full rounded-2xl bg-white/70" />
                <div className="relative flex items-center gap-3 rounded-2xl bg-white px-3.5 py-3 shadow-card">
                  <span className="w-10 h-10 rounded-xl bg-peach text-accent flex items-center justify-center shrink-0">
                    <LogIn size={18} />
                  </span>
                  <Link to={`/reservations?stay=${next.id}`} className="min-w-0 flex-1">
                    <p className="text-[13.5px] font-semibold text-[#1D1D1F] truncate">Prochaine arrivée · {next.guest}</p>
                    <p className="text-[12px] text-[#6E6E73] truncate">
                      {next.villa.name} · {next.checkIn === today?.date ? 'aujourd’hui' : shortDay(next.checkIn)}
                      {next.invited ? '' : ' · à inviter'}
                    </p>
                  </Link>
                  <button
                    type="button"
                    onClick={() => setDismissed((d) => [...d, next.id])}
                    aria-label="Voir la suivante"
                    title="Voir la suivante"
                    className="w-8 h-8 rounded-full border border-[#E5E5EA] text-[#6E6E73] hover:text-[#1D1D1F] inline-flex items-center justify-center shrink-0"
                  >
                    <X size={14} />
                  </button>
                </div>
              </div>
            ) : (
              <p className="text-[13.5px] text-white/70">Aucune arrivée prévue dans les 7 jours.</p>
            )}
          </motion.section>

          {/* Invite the guests, as the offer card of the reference */}
          <Tile delay={6} className="p-3 sm:p-3">
            <div className="grid grid-cols-[minmax(0,0.9fr)_minmax(0,1.1fr)] gap-4 items-stretch">
              <div className="rounded-[22px] overflow-hidden bg-sand min-h-[168px]">
                {(withPhotos[1] ?? withPhotos[0]) && <img src={photoOf(withPhotos[1] ?? withPhotos[0])!} alt="" loading="lazy" className="w-full h-full object-cover" />}
              </div>
              <div className="py-3 pr-2 flex flex-col">
                <p className="text-[21px] leading-[1.15] font-semibold tracking-[-0.02em] text-ink">Offrez le livret d’accueil</p>
                <p className="mt-2 text-[13.5px] leading-relaxed text-ink-soft">Adresse, codes, wifi et extras à réserver : un lien personnel pour chaque client.</p>
                <Link to="/accueil" className="mt-auto pt-4 self-start">
                  <span className="inline-flex items-center gap-2 h-10 pl-2 pr-4 rounded-full bg-sand text-ink text-[14px] font-semibold hover:opacity-90">
                    <span className="w-7 h-7 rounded-full bg-surface inline-flex items-center justify-center">
                      <Send size={13} />
                    </span>
                    Inviter un client
                  </span>
                </Link>
              </div>
            </div>
          </Tile>
        </div>
      </div>

      {/* ── Right: the week, its stays, what is waiting ── */}
      <aside className="grid gap-6 content-start min-w-0">
        <motion.section {...rise(2)} className="min-w-0">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-[28px] font-semibold tracking-[-0.03em] text-ink first-letter:uppercase">{weekTitle || ' '}</h2>
            <div className="flex gap-2">
              <button type="button" onClick={() => moveWeek(-1)} aria-label="Semaine précédente" className="w-10 h-10 rounded-full bg-surface inline-flex items-center justify-center text-ink hover:shadow-card">
                <ChevronLeft size={18} />
              </button>
              <button type="button" onClick={() => moveWeek(1)} aria-label="Semaine suivante" className="w-10 h-10 rounded-full bg-surface inline-flex items-center justify-center text-ink hover:shadow-card">
                <ChevronRight size={18} />
              </button>
            </div>
          </div>
          <div className="mt-4 grid grid-cols-7 gap-1.5" role="tablist" aria-label="Jours de la semaine">
            {(week?.days ?? []).map((d) => {
              const t = utc(d.date);
              const isToday = d.date === todayIso();
              const isSel = d.date === selected;
              const moves = d.arrivals.length + d.departures.length;
              return (
                <button
                  key={d.date}
                  type="button"
                  role="tab"
                  aria-selected={isSel}
                  onClick={() => setSelected(d.date)}
                  title={`${plural(d.arrivals.length, 'arrivée')}, ${plural(d.departures.length, 'départ')}`}
                  className={cn(
                    'relative flex flex-col items-center gap-1 py-2.5 rounded-2xl transition-colors',
                    isSel ? 'bg-ink text-surface' : isToday ? 'bg-surface text-ink ring-1 ring-ink/20' : 'text-ink hover:bg-surface',
                  )}
                >
                  <span className={cn('text-[11.5px] capitalize', isSel ? 'text-surface/80' : 'text-muted')}>{t.toLocaleDateString('fr-FR', { weekday: 'short', timeZone: 'UTC' }).replace('.', '')}</span>
                  <span className="text-[16px] font-semibold tabular">{t.getUTCDate()}</span>
                  <span className={cn('w-1.5 h-1.5 rounded-full', moves ? (isSel ? 'bg-sand' : 'bg-primary') : 'bg-transparent')} />
                </button>
              );
            })}
          </div>
        </motion.section>

        <motion.section {...rise(3)} className="min-w-0">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-[22px] font-semibold tracking-[-0.02em] text-ink">Séjours du jour</h2>
            <Link to="/reservations" className={roundIcon} aria-label="Ouvrir le calendrier">
              <CalendarDays size={18} />
            </Link>
          </div>
          <div className="mt-3 flex gap-3 overflow-x-auto snap-x scrollbar-none -mx-1 px-1 pb-1">
            {!week ? (
              Array.from({ length: 2 }).map((_, i) => <Skeleton key={i} className="w-[168px] h-[210px] rounded-[22px] shrink-0" />)
            ) : dayCards.length === 0 ? (
              <p className="w-full rounded-[22px] bg-surface px-4 py-8 text-center text-[13.5px] text-muted">Aucune arrivée, aucun départ ni séjour en cours ce jour-là.</p>
            ) : (
              dayCards.map(({ s, kind }) => (
                <Link key={`${kind}-${s.id}`} to={`/reservations?stay=${s.id}`} className="group w-[168px] shrink-0 snap-start rounded-[22px] bg-surface p-2.5">
                  <div className="relative aspect-[4/3] rounded-2xl overflow-hidden bg-surface-2">
                    {s.villa.photo ? (
                      <img src={s.villa.photo} alt="" loading="lazy" className="w-full h-full object-cover transition-transform duration-500 group-hover:scale-[1.04]" />
                    ) : (
                      <div className="w-full h-full flex items-center justify-center text-line-strong">
                        <Building2 size={26} />
                      </div>
                    )}
                    <span className={cn('absolute top-2 left-2 h-6 px-2 rounded-full text-[11px] font-semibold inline-flex items-center', kind === 'Arrivée' ? 'bg-primary text-on-primary' : kind === 'Départ' ? 'bg-surface text-ink' : 'bg-[#1D1D1F]/80 text-white')}>
                      {kind}
                    </span>
                    {s.nights != null && <span className="absolute bottom-2 right-2 h-6 px-2 rounded-full bg-[#1D1D1F]/85 text-white text-[11px] font-semibold inline-flex items-center">{plural(s.nights, 'nuit')}</span>}
                  </div>
                  <p className="mt-2 px-0.5 text-[13px] font-semibold leading-snug text-ink line-clamp-2">{s.guest}</p>
                  <p className="px-0.5 text-[12px] text-muted truncate">{s.villa.name}</p>
                  <p className="mt-1.5 px-0.5 flex items-center gap-2.5 text-[11.5px] text-muted whitespace-nowrap">
                    <span className="inline-flex items-center gap-1">
                      <CalendarDays size={12} /> {shortDay(s.checkIn)}
                    </span>
                    {s.guests != null && (
                      <span className="inline-flex items-center gap-1">
                        <Users size={12} /> {s.guests}
                      </span>
                    )}
                    <span className={cn('ml-auto inline-flex items-center', s.invited ? 'text-success' : 'text-accent')} title={s.invited ? 'Client invité à son espace séjour' : 'Client pas encore invité'}>
                      <Send size={12} />
                      <span className="sr-only">{s.invited ? 'invité' : 'à inviter'}</span>
                    </span>
                  </p>
                </Link>
              ))
            )}
          </div>
        </motion.section>

        <motion.section {...rise(4)} className="min-w-0">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-[22px] font-semibold tracking-[-0.02em] text-ink">À suivre</h2>
            <Link to="/notifications" className="w-8 h-8 rounded-full bg-ink text-surface inline-flex items-center justify-center" aria-label="Toutes les notifications">
              <Bell size={15} />
            </Link>
          </div>
          <div className="mt-2 flex gap-5 border-b border-line text-[13.5px]" role="tablist">
            {(
              [
                ['todo', `À faire${todo.length ? ` (${todo.length})` : ''}`],
                ['news', 'Notifications'],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                role="tab"
                aria-selected={sideTab === key}
                onClick={() => setSideTab(key)}
                className={cn('-mb-px pb-2 border-b-2 transition-colors', sideTab === key ? 'border-ink text-ink font-semibold' : 'border-transparent text-muted hover:text-ink')}
              >
                {label}
              </button>
            ))}
          </div>
          <div className="mt-3 space-y-2.5">
            {sideTab === 'todo' ? (
              todo.length === 0 ? (
                <p className="rounded-[20px] bg-surface px-4 py-6 text-center text-[13.5px] text-success font-semibold">Tout est à jour. Rien n’attend.</p>
              ) : (
                todo.map((t) => (
                  <Link key={t.label} to={t.to} className="flex items-start gap-3 rounded-[20px] bg-surface p-3.5 hover:shadow-card transition-shadow">
                    <span className="w-10 h-10 rounded-full bg-peach text-accent flex items-center justify-center shrink-0">
                      <t.icon size={17} />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block text-[13.5px] font-medium leading-snug text-ink">{t.label}</span>
                      <span className="mt-1 block text-[11.5px] text-muted">{t.kind}</span>
                    </span>
                    <span className="h-6 min-w-[26px] px-2 rounded-full bg-ink text-surface text-[12px] font-semibold inline-flex items-center justify-center tabular">{t.count}</span>
                  </Link>
                ))
              )
            ) : notices.length === 0 ? (
              <p className="rounded-[20px] bg-surface px-4 py-6 text-center text-[13.5px] text-muted">Aucune notification.</p>
            ) : (
              notices.slice(0, 5).map((n) => (
                <Link key={n.id} to="/notifications" className="flex items-start gap-3 rounded-[20px] bg-surface p-3.5 hover:shadow-card transition-shadow">
                  <span className={cn('w-10 h-10 rounded-full flex items-center justify-center shrink-0 text-[13px] font-semibold', n.isRead ? 'bg-surface-2 text-ink-soft' : 'bg-sand text-ink')}>
                    {initials(n.title) || <Bell size={15} />}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block text-[13.5px] font-medium leading-snug text-ink line-clamp-2">{n.title}</span>
                    {n.body && <span className="block text-[12px] text-ink-soft line-clamp-1">{n.body}</span>}
                    <span className="mt-1 flex items-center justify-between text-[11.5px] text-muted">
                      <span>{n.isRead ? 'Lue' : 'Nouvelle'}</span>
                      <span>{ago(n.createdAt)}</span>
                    </span>
                  </span>
                  <span className="h-6 px-2 rounded-full bg-ink text-surface text-[11px] font-semibold inline-flex items-center gap-1 shrink-0">
                    <Link2 size={11} /> Voir
                  </span>
                </Link>
              ))
            )}
          </div>
        </motion.section>
      </aside>
    </div>
  );
}
