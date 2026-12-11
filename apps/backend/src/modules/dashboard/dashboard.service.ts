import { Injectable, Optional } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { FinanceService } from '../finance/finance.service';
import { PerformanceService } from '../finance/performance.service';
import { listingLabel } from '../../common/villa-name';

const DAY = 86_400_000;
const LIVE = ['CONFIRMED', 'ACTIVE', 'COMPLETED'] as const;
/** What a stay card needs: who, the house's photo, the listing booked, dates. */
const STAY_CARD_SELECT = {
  id: true, label: true, checkIn: true, checkOut: true, guests: true, invitedAt: true, logifyId: true, source: true,
  client: { select: { firstName: true, lastName: true } },
  villa: { select: { id: true, name: true, bedrooms: true, coverImage: true, images: true, formulas: { select: { id: true }, take: 1 }, parentVilla: { select: { id: true, name: true, coverImage: true, images: true } } } },
} as const;
const utcDay = (d: Date) => new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
const iso = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : null);

@Injectable()
export class DashboardService {
  constructor(
    private prisma: PrismaService,
    private finance: FinanceService,
    @Optional() private performance?: PerformanceService,
  ) {}

  /** A stay as a card: the guest, the house's photo and the listing booked (its formula). */
  private stayCard(s: any) {
    const house = s.villa.parentVilla ?? s.villa;
    return {
      id: s.id as string,
      guest: (s.label || [s.client?.firstName, s.client?.lastName].filter(Boolean).join(' ') || 'Client') as string,
      villa: {
        id: house.id as string,
        name: listingLabel(s.villa, !!s.villa.parentVilla || s.villa.formulas.length > 0),
        photo: (house.coverImage || house.images?.[0] || s.villa.coverImage || s.villa.images?.[0] || null) as string | null,
      },
      checkIn: iso(s.checkIn),
      checkOut: iso(s.checkOut),
      nights: s.checkIn && s.checkOut ? Math.round((s.checkOut.getTime() - s.checkIn.getTime()) / DAY) : null,
      guests: s.source?.startsWith('extras') ? null : (s.guests as number),
      invited: !!s.invitedAt,
    };
  }

  /**
   * The week from Monday (of `start`, or of today): for each day its arrivals,
   * departures and the stays under way, as cards with the villa's photo.
   */
  async week(start?: string) {
    const base = start && /^\d{4}-\d{2}-\d{2}$/.test(start) ? new Date(`${start}T00:00:00Z`) : utcDay(new Date());
    const monday = new Date(base.getTime() - ((base.getUTCDay() + 6) % 7) * DAY);
    const end = new Date(monday.getTime() + 7 * DAY);
    const stays = await this.prisma.reservation.findMany({
      where: { status: { in: [...LIVE] }, checkIn: { lte: end }, checkOut: { gte: monday } },
      orderBy: { checkIn: 'asc' },
      take: 500,
      select: STAY_CARD_SELECT,
    });
    const days = Array.from({ length: 7 }, (_, i) => {
      const t = monday.getTime() + i * DAY;
      return {
        date: new Date(t).toISOString().slice(0, 10),
        arrivals: stays.filter((s) => s.checkIn?.getTime() === t).map((s) => this.stayCard(s)),
        departures: stays.filter((s) => s.checkOut?.getTime() === t).map((s) => this.stayCard(s)),
        inHouse: stays.filter((s) => s.checkIn && s.checkOut && s.checkIn.getTime() < t && s.checkOut.getTime() > t).map((s) => this.stayCard(s)),
      };
    });
    return { start: iso(monday), days };
  }

  /**
   * Home figures: occupancy of the month, the month before and the same month last
   * year; and for this week and this month, extras realised out of all, arrivals and
   * nights booked.
   */
  async overview() {
    const now = utcDay(new Date());
    const monthLabel = (d: Date, withYear = false) => d.toLocaleDateString('fr-FR', { month: 'short', ...(withYear ? { year: '2-digit' } : {}), timeZone: 'UTC' });
    let occupancy: { label: string; rate: number | null; current?: boolean }[] = [];
    if (this.performance) {
      const prevMonth = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 1, 15));
      const [cur, prev] = await Promise.all([this.performance.report('month', now), this.performance.report('month', prevMonth)]);
      const lastYear = new Date(Date.UTC(now.getUTCFullYear() - 1, now.getUTCMonth(), 15));
      occupancy = [
        { label: monthLabel(lastYear, true), rate: cur.totals.previous.occupancy },
        { label: monthLabel(prevMonth), rate: prev.totals.current.occupancy },
        { label: monthLabel(now), rate: cur.totals.current.occupancy, current: true },
      ];
    }
    const period = async (from: Date, to: Date) => {
      const [extras, stays] = await Promise.all([
        this.prisma.order.findMany({ where: { scheduledAt: { gte: from, lt: to }, status: { not: 'CANCELLED' } }, select: { status: true } }),
        this.prisma.reservation.findMany({ where: { status: { in: [...LIVE] }, checkIn: { lt: to }, checkOut: { gt: from } }, select: { checkIn: true, checkOut: true } }),
      ]);
      const nights = stays.reduce((n, s) => {
        if (!s.checkIn || !s.checkOut) return n;
        const a = Math.max(s.checkIn.getTime(), from.getTime());
        const b = Math.min(s.checkOut.getTime(), to.getTime());
        return n + Math.max(0, Math.round((b - a) / DAY));
      }, 0);
      return {
        extrasDone: extras.filter((e) => e.status === 'COMPLETED' || e.status === 'IN_PROGRESS').length,
        extrasTotal: extras.length,
        extrasToConfirm: extras.filter((e) => e.status === 'PENDING').length,
        arrivals: stays.filter((s) => s.checkIn && s.checkIn >= from && s.checkIn < to).length,
        nights,
      };
    };
    const monday = new Date(now.getTime() - ((now.getUTCDay() + 6) % 7) * DAY);
    const monthStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
    const monthEnd = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1));
    const [week, month] = await Promise.all([period(monday, new Date(monday.getTime() + 7 * DAY)), period(monthStart, monthEnd)]);
    return { occupancy, week, month };
  }

  async getSummary() {
    const now = new Date();
    const startOfMonth = new Date(now.getFullYear(), now.getMonth(), 1);
    // Stay dates are calendar days stored at 00:00 UTC.
    const today = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));

    const [
      month,
      staysUnderWay,
      pendingOrders,
      recentReservations,
      villaCount,
      activeVillaCount,
      clientsThisMonth,
      ordersThisMonth,
    ] = await Promise.all([
      // Revenue of the month: exactly the figure of the Finances page (accommodation of the
      // nights of the month + extras realised), converted to dirhams.
      this.finance.getDashboard('month', undefined, now),
      // Stays under way today (arrival ≤ today ≤ departure), not every confirmed booking.
      this.prisma.reservation.findMany({
        where: { status: { in: ['CONFIRMED', 'ACTIVE', 'COMPLETED'] }, checkIn: { lt: new Date(today.getTime() + 86_400_000) }, checkOut: { gte: today } },
        select: { checkOut: true, villaId: true, villa: { select: { parentVillaId: true } } },
      }),
      this.prisma.order.count({
        where: { status: 'PENDING' },
      }),
      this.prisma.reservation.findMany({
        take: 5,
        orderBy: { createdAt: 'desc' },
        include: {
          client: { select: { id: true, firstName: true, lastName: true, email: true, avatar: true } },
          villa: { select: { id: true, name: true, city: true, coverImage: true } },
        },
      }),
      this.prisma.villa.count(),
      this.prisma.villa.count({ where: { isActive: true } }),
      this.prisma.user.count({
        where: { role: 'CLIENT', createdAt: { gte: startOfMonth } },
      }),
      this.prisma.order.count({
        where: { createdAt: { gte: startOfMonth } },
      }),
    ]);

    const t = month.totals;
    const revenueChange = month.changes.revenue ?? 0;
    // Occupancy tonight: active houses with a stay tonight (a house and its formulas count once).
    const activeHouses = await this.prisma.villa.count({ where: { isActive: true, parentVillaId: null } });
    const occupiedHouses = new Set(
      staysUnderWay.filter((r) => r.checkOut! > today).map((r) => r.villa.parentVillaId ?? r.villaId),
    ).size;
    const occupancyRate = activeHouses > 0 ? Math.min(100, Math.round((occupiedHouses / activeHouses) * 100)) : 0;
    const activeReservations = staysUnderWay.length;

    return {
      kpis: {
        totalRevenue: t.revenue,
        /** The two parts of totalRevenue. */
        accommodationRevenue: t.accommodation,
        extrasRevenue: t.extras,
        /** Currency of totalRevenue. */
        revenueCurrency: month.currency,
        /** True when totalRevenue adds amounts of other currencies converted to MAD. */
        revenueConverted: month.converted && month.currencies.some((r) => r.currency !== 'MAD'),
        fx: month.fx,
        revenueByCurrency: month.currencies,
        revenueChange: Math.round(revenueChange),
        previousMonth: month.previousRange.label,
        activeReservations,
        pendingOrders,
        activeVillas: activeVillaCount,
        totalVillas: villaCount,
        occupancyRate,
        activeClients: clientsThisMonth,
        ordersThisMonth,
      },
      recentReservations,
    };
  }
  /**
   * The home page: today's arrivals and departures, stays under way and the arrivals of the
   * week (with the villa's photo), and what is waiting to be done.
   */
  async today() {
    const DAY = 86_400_000;
    const now = new Date();
    const today = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
    const in7 = new Date(today.getTime() + 7 * DAY);
    const previousMonth = (() => {
      const d = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth() - 1, 1));
      return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
    })();
    const [stays, pendingRequests, overdueExtras, draftStatements] = await Promise.all([
      this.prisma.reservation.findMany({
        where: { status: { in: ['CONFIRMED', 'ACTIVE', 'COMPLETED'] }, checkIn: { lte: in7 }, checkOut: { gte: today } },
        orderBy: { checkIn: 'asc' },
        take: 200,
        select: {
          id: true, label: true, checkIn: true, checkOut: true, guests: true, invitedAt: true, logifyId: true, source: true,
          client: { select: { firstName: true, lastName: true } },
          villa: { select: { id: true, name: true, bedrooms: true, coverImage: true, images: true, formulas: { select: { id: true }, take: 1 }, parentVilla: { select: { id: true, name: true, coverImage: true, images: true } } } },
        },
      }),
      // Requests from guests waiting for the team's answer.
      this.prisma.order.count({ where: { status: 'PENDING', scheduledAt: { gte: today } } }),
      // Extras whose day has passed but never closed (not in the revenue until they are).
      this.prisma.order.count({ where: { status: { in: ['PENDING', 'CONFIRMED'] }, scheduledAt: { lt: today } } }),
      this.prisma.ownerStatement.count({ where: { month: previousMonth, status: 'DRAFT' } }),
    ]);
    const card = (s: (typeof stays)[number]) => {
      const house = s.villa.parentVilla ?? s.villa;
      const day = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : null);
      return {
        id: s.id,
        guest: s.label || [s.client?.firstName, s.client?.lastName].filter(Boolean).join(' ') || 'Client',
        villa: { id: house.id, name: listingLabel(s.villa, !!s.villa.parentVilla || s.villa.formulas.length > 0), photo: house.coverImage || house.images?.[0] || s.villa.coverImage || s.villa.images?.[0] || null },
        checkIn: day(s.checkIn),
        checkOut: day(s.checkOut),
        nights: s.checkIn && s.checkOut ? Math.round((s.checkOut.getTime() - s.checkIn.getTime()) / DAY) : null,
        guests: s.source?.startsWith('extras') ? null : s.guests,
        invited: !!s.invitedAt,
      };
    };
    const t = today.getTime();
    const arrivals = stays.filter((s) => s.checkIn && s.checkIn.getTime() === t).map(card);
    const departures = stays.filter((s) => s.checkOut && s.checkOut.getTime() === t).map(card);
    const inHouse = stays.filter((s) => s.checkIn && s.checkOut && s.checkIn.getTime() < t && s.checkOut.getTime() > t).map(card);
    const upcoming = stays.filter((s) => s.checkIn && s.checkIn.getTime() > t).map(card);
    const toInvite = [...arrivals, ...upcoming].filter((c) => !c.invited).length;
    return {
      date: today.toISOString().slice(0, 10),
      arrivals,
      departures,
      inHouse,
      upcoming,
      todo: { pendingRequests, overdueExtras, toInvite, draftStatements, statementsMonth: previousMonth },
    };
  }
}
