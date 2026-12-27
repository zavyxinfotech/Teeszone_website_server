import client from "../utils/prisma";
import logger from "../utils/logger";
import { deleteS3ObjectByKey, extractS3Key } from "./s3.service";

const CLEANUP_INTERVAL_MS = 6 * 60 * 60 * 1000; // Every 6 hours

/**
 * Checks whether an S3 key is still referenced by any active design, cart item, or non-expired draft.
 * Prevents deleting assets that belong to a saved design, cart item, or completed order.
 */
export async function isS3KeyReferenced(
  key: string,
  excludeDraftId?: string
): Promise<boolean> {
  if (!key) return false;

  const [draftRef, designRef, cartRef] = await Promise.all([
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (client as any).customizationDraft.findFirst({
      where: {
        ...(excludeDraftId ? { id: { not: excludeDraftId } } : {}),
        OR: [
          { originalLogoKey: key },
          { croppedLogoKey: key },
          { frontPreviewKey: key },
          { backPreviewKey: key },
          { originalLogoUrl: { contains: key } },
          { croppedLogoUrl: { contains: key } },
        ],
      },
      select: { id: true },
    }),
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (client as any).userCustomDesign.findFirst({
      where: {
        OR: [
          { logoUrl: { contains: key } },
          { originalLogoUrl: { contains: key } },
          { croppedLogoUrl: { contains: key } },
          { frontLogoUrl: { contains: key } },
          { backLogoUrl: { contains: key } },
          { frontPreviewUrl: { contains: key } },
          { backPreviewUrl: { contains: key } },
        ],
      },
      select: { id: true },
    }),
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (client as any).userCartItem.findFirst({
      where: {
        OR: [
          { image: { contains: key } },
          { frontPreviewUrl: { contains: key } },
          { backPreviewUrl: { contains: key } },
          { frontLogoUrl: { contains: key } },
          { backLogoUrl: { contains: key } },
        ],
      },
      select: { id: true },
    }),
  ]);

  if (draftRef || designRef || cartRef) return true;

  // Never delete assets referenced in placed orders
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const recentOrders = await (client as any).userOrder.findMany({
    select: { items: true },
    orderBy: { createdAt: "desc" },
    take: 500,
  });

  for (const ord of recentOrders) {
    try {
      if (JSON.stringify(ord.items || []).includes(key)) {
        return true;
      }
    } catch {
      // ignore serialization issues
    }
  }

  return false;
}

/**
 * Safely deletes expired guest customization drafts and orphaned temporary S3 assets.
 * Never deletes user-owned saved/cart/ordered drafts.
 */
export async function cleanupExpiredDrafts(): Promise<{
  deletedDrafts: number;
  deletedS3Assets: number;
}> {
  const now = new Date();
  let deletedDrafts = 0;
  let deletedS3Assets = 0;

  try {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const expired = await (client as any).customizationDraft.findMany({
      where: {
        userId: null,
        status: { in: ["GUEST_DRAFT", "EXPIRED"] },
        expiresAt: { lt: now },
      },
      take: 100,
    });

    for (const draft of expired) {
      const candidateKeys = Array.from(
        new Set(
          [
            draft.originalLogoKey,
            draft.croppedLogoKey,
            draft.frontPreviewKey,
            draft.backPreviewKey,
            extractS3Key(draft.originalLogoUrl || ""),
            extractS3Key(draft.croppedLogoUrl || ""),
            extractS3Key(draft.frontPreviewUrl || ""),
            extractS3Key(draft.backPreviewUrl || ""),
          ].filter((k): k is string => Boolean(k && k.includes("tmp-custom-logos/")))
        )
      );

      for (const key of candidateKeys) {
        const stillUsed = await isS3KeyReferenced(key, draft.id);
        if (!stillUsed) {
          const ok = await deleteS3ObjectByKey(key);
          if (ok) deletedS3Assets++;
        }
      }

      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      await (client as any).customizationDraft.delete({
        where: { id: draft.id },
      });
      deletedDrafts++;
    }

    // Also clean up abandoned temporary guest logo_assets older than 7 days
    const tempCutoff = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const staleAssets = await (client as any).logoAsset.findMany({
      where: {
        userId: null,
        isDeleted: false,
        processingStatus: { not: "FINALIZED" },
        updatedAt: { lt: tempCutoff },
      },
      take: 100,
    });

    for (const asset of staleAssets) {
      const tempKeys = [asset.originalS3Key, asset.processedS3Key].filter(
        (k: unknown): k is string =>
          typeof k === "string" && k.length > 0 && !k.startsWith("local-pending/")
      );
      for (const key of tempKeys) {
        const stillUsed = await isS3KeyReferenced(key);
        if (!stillUsed) {
          const ok = await deleteS3ObjectByKey(key);
          if (ok) deletedS3Assets++;
        }
      }
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      await (client as any).logoAsset.update({
        where: { id: asset.id },
        data: { isDeleted: true },
      });
    }

    if (deletedDrafts > 0 || deletedS3Assets > 0) {
      logger.info({ deletedDrafts, deletedS3Assets }, "Cleaned up expired guest customization drafts");
    }
  } catch (err) {
    logger.warn({ error: err }, "Expired draft cleanup skipped or encountered an error");
  }

  return { deletedDrafts, deletedS3Assets };
}

export function startDraftCleanupScheduler(): NodeJS.Timeout {
  const timer = setInterval(() => {
    void cleanupExpiredDrafts();
  }, CLEANUP_INTERVAL_MS);
  timer.unref();
  return timer;
}
