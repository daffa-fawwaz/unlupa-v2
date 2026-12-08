import { prisma } from '../db';
import { QuranPageStatus, FSRSStateEnum, MapanScheduleMode, Prisma, Role, Plan } from '@prisma/client';
import { createError } from '../middleware/errorHandler';
import { updateQuranFSRS, isDue } from '../../lib/fsrs';
import { FSRSState } from '../../types';
import { getJuzForPage } from '../../data/quranData';
import { systemConfigService } from './systemConfigService';


export interface ReviewQuranPageInput {
  rating: 1 | 2 | 3;
  notes?: string;
  issueTypes?: string[];
  problemAyahs?: string;
  reviewerName?: string;
  /** Idempotency key supplied by the client for offline replay. */
  clientMutationId?: string;
  /** Original review time, so a delayed replay keeps its real schedule anchor. */
  reviewedAt?: string;
}

export const quranService = {
  /**
   * Get all active or customized Quran pages for a specific user
   */
  async getUserQuranPages(userId: string) {
    if (!userId) {
      throw createError('User ID tidak valid', 400, 'INVALID_USER_ID');
    }

    const pages = await prisma.userQuranPage.findMany({
      where: { userId },
      include: {
        reviewLogs: {
          orderBy: { date: 'desc' },
          take: 50,
        },
      },
      orderBy: { pageNumber: 'asc' },
    });

    return pages;
  },

  /**
   * Get single Quran page details and review history
   */
  async getUserQuranPage(userId: string, pageNumber: number) {
    if (!userId || !pageNumber || pageNumber < 1 || pageNumber > 604) {
      throw createError('Nomor halaman tidak valid (1-604)', 400, 'INVALID_PAGE_NUMBER');
    }

    const page = await prisma.userQuranPage.findUnique({
      where: {
        userId_pageNumber: { userId, pageNumber },
      },
      include: {
        reviewLogs: {
          orderBy: { date: 'desc' },
          take: 50,
        },
      },
    });

    return page;
  },

  /**
   * Activate a Quran page for user's murajaah schedule
   */
  async activateQuranPage(userId: string, pageNumber: number) {
    if (!userId || !pageNumber || pageNumber < 1 || pageNumber > 604) {
      throw createError('Nomor halaman tidak valid (1-604)', 400, 'INVALID_PAGE_NUMBER');
    }

    const now = new Date();

    const existing = await prisma.userQuranPage.findUnique({
      where: {
        userId_pageNumber: { userId, pageNumber },
      },
    });

    // If activating an inactive or new page, verify tier limits for free accounts
    if (!existing || !existing.isActive) {
      const user = await prisma.user.findUnique({
        where: { id: userId },
        select: { role: true, plan: true },
      });
      const isPro = user?.role === Role.ADMIN || user?.role === Role.SUPERADMIN || user?.plan === Plan.PREMIUM || user?.plan === Plan.INSTITUTIONAL;
      if (!isPro) {
        const tierConfig = await systemConfigService.getTierConfig();
        const activePages = await prisma.userQuranPage.findMany({
          where: { userId, isActive: true },
          select: { pageNumber: true },
        });
        const activeJuzSet = new Set(activePages.map(p => getJuzForPage(p.pageNumber)));
        const targetJuz = getJuzForPage(pageNumber);

        if (!activeJuzSet.has(targetJuz) && activeJuzSet.size >= tierConfig.freeTier.maxActiveQuranJuz) {
          throw createError(
            `Batas kuota Juz Al-Qur'an aktif untuk akun Free (${tierConfig.freeTier.maxActiveQuranJuz} Juz) telah tercapai. Upgrade ke Unlupa Pro untuk mengaktifkan seluruh 30 Juz.`,
            403,
            'TIER_LIMIT_REACHED'
          );
        }
      }
    }

    if (existing) {
      const nextStatus = existing.status === QuranPageStatus.INACTIVE
        ? QuranPageStatus.ACTIVE
        : existing.status;

      const updated = await prisma.userQuranPage.update({
        where: { id: existing.id },
        data: {
          isActive: true,
          status: nextStatus,
          activatedAt: existing.activatedAt || now,
          nextReview: existing.nextReview || now,
        },
        include: {
          reviewLogs: {
            orderBy: { date: 'desc' },
            take: 50,
          },
        },
      });
      return updated;
    }

    const created = await prisma.userQuranPage.create({
      data: {
        userId,
        pageNumber,
        isActive: true,
        activatedAt: now,
        status: QuranPageStatus.ACTIVE,
        state: FSRSStateEnum.NEW,
        stability: 0,
        difficulty: 10.0,
        reps: 0,
        lapses: 0,
        nextReview: now,
      },
      include: {
        reviewLogs: {
          orderBy: { date: 'desc' },
          take: 50,
        },
      },
    });

    return created;
  },

  /**
   * Deactivate a Quran page from user's murajaah schedule (preserves FSRS history)
   */
  async deactivateQuranPage(userId: string, pageNumber: number) {
    if (!userId || !pageNumber || pageNumber < 1 || pageNumber > 604) {
      throw createError('Nomor halaman tidak valid (1-604)', 400, 'INVALID_PAGE_NUMBER');
    }

    const existing = await prisma.userQuranPage.findUnique({
      where: {
        userId_pageNumber: { userId, pageNumber },
      },
    });

    if (!existing) {
      // If record did not exist yet, create inactive placeholder
      return await prisma.userQuranPage.create({
        data: {
          userId,
          pageNumber,
          isActive: false,
          status: QuranPageStatus.INACTIVE,
          state: FSRSStateEnum.NEW,
        },
        include: {
          reviewLogs: true,
        },
      });
    }

    const updated = await prisma.userQuranPage.update({
      where: { id: existing.id },
      data: {
        isActive: false,
      },
      include: {
        reviewLogs: {
          orderBy: { date: 'desc' },
          take: 50,
        },
      },
    });

    return updated;
  },

  /**
   * Submit an FSRS-6 evaluation review for a Quran page
   */
  async reviewQuranPage(userId: string, pageNumber: number, input: ReviewQuranPageInput) {
    if (!userId || !pageNumber || pageNumber < 1 || pageNumber > 604) {
      throw createError('Nomor halaman tidak valid (1-604)', 400, 'INVALID_PAGE_NUMBER');
    }

    if (![1, 2, 3].includes(input.rating)) {
      throw createError('Rating harus bernilai 1, 2, atau 3', 400, 'INVALID_RATING');
    }

    // Use the client-supplied review time for delayed replays, but never trust a
    // far-future timestamp.
    const parsedReviewDate = input.reviewedAt
      ? new Date(input.reviewedAt)
      : new Date();
    let now =
      Number.isFinite(parsedReviewDate.getTime()) &&
      parsedReviewDate.getTime() <= Date.now() + 5 * 60 * 1000
        ? parsedReviewDate
        : new Date();

    return await prisma.$transaction(async (tx) => {
      // 0. Idempotency: a replayed mutation returns the already-stored result
      if (input.clientMutationId) {
        const existingLog = await tx.quranPageReviewLog.findUnique({
          where: { clientMutationId: input.clientMutationId },
        });
        if (existingLog) {
          const existingPage = await tx.userQuranPage.findUnique({
            where: { id: existingLog.userQuranPageId },
          });
          if (!existingPage || existingPage.userId !== userId) {
            throw createError(
              'ID mutasi sudah digunakan oleh pengguna lain',
              409,
              'DUPLICATE_MUTATION_ID',
            );
          }
          return {
            page: existingPage,
            reviewLog: existingLog,
            fsrsResult: null,
            duplicate: true,
          };
        }
      }

      // 1. Get or create page record
      let page = await tx.userQuranPage.findUnique({
        where: {
          userId_pageNumber: { userId, pageNumber },
        },
      });

      if (!page) {
        page = await tx.userQuranPage.create({
          data: {
            userId,
            pageNumber,
            isActive: true,
            activatedAt: now,
            status: QuranPageStatus.ACTIVE,
            state: FSRSStateEnum.NEW,
            stability: 0,
            difficulty: 10.0,
            reps: 0,
            lapses: 0,
            nextReview: now,
          },
        });
      }

      // Stale replay: another device already reviewed this page later. Keeping
      // the newer server state prevents an old offline review from rewinding it.
      // Only replayed reviews carry `reviewedAt`, so a live review is never
      // rejected because of client clock skew.
      if (
        input.reviewedAt &&
        page.lastReview &&
        now.getTime() < page.lastReview.getTime()
      ) {
        return {
          page,
          reviewLog: null,
          fsrsResult: null,
          ignored: true,
        };
      }

      // 2. Prepare FSRS State representation
      const currentState: FSRSState = {
        stability: page.stability,
        difficulty: page.difficulty,
        reps: page.reps,
        lapses: page.lapses,
        lastReview: page.lastReview ? page.lastReview.toISOString() : null,
        nextReview: page.nextReview ? page.nextReview.toISOString() : null,
        state: (page.state.toLowerCase() as FSRSState['state']) || 'new',
      };

      const previousInterval = Math.round((currentState.stability || 0) * 0.4025587);

      // 3. Compute accurate FSRS-6 state update
      const fsrsResult = updateQuranFSRS(currentState, input.rating, now);

      const nextStateEnum = fsrsResult.newState.state.toUpperCase() as FSRSStateEnum;
      const nextStatusEnum = fsrsResult.isMasteredForNow
        ? QuranPageStatus.MASTERED_FOR_NOW
        : QuranPageStatus.ACTIVE;

      // 4. Update page with new FSRS memory values
      const updatedPage = await tx.userQuranPage.update({
        where: { id: page.id },
        data: {
          isActive: true,
          status: nextStatusEnum,
          stability: fsrsResult.newState.stability,
          difficulty: fsrsResult.newState.difficulty,
          reps: fsrsResult.newState.reps,
          lapses: fsrsResult.newState.lapses,
          lastReview: fsrsResult.newState.lastReview ? new Date(fsrsResult.newState.lastReview) : now,
          nextReview: fsrsResult.newState.nextReview ? new Date(fsrsResult.newState.nextReview) : null,
          state: nextStateEnum,
          mapanCelebrated: page.mapanCelebrated || fsrsResult.isMasteredForNow,
        },
      });

      // 5. Create immutable review log record
      const reviewLog = await tx.quranPageReviewLog.create({
        data: {
          userQuranPageId: page.id,
          date: now,
          rating: input.rating,
          previousInterval,
          newInterval: fsrsResult.nextIntervalDays,
          wasDue: isDue(currentState.nextReview, page.isActive, currentState.lastReview),
          notes: input.notes?.trim() || null,
          issueTypes: input.issueTypes || [],
          problemAyahs: input.problemAyahs?.trim() || null,
          reviewerName: input.reviewerName?.trim() || null,
          clientMutationId: input.clientMutationId || null,
        },
      });

      return {
        page: updatedPage,
        reviewLog,
        fsrsResult,
      };
    });
  },
};
