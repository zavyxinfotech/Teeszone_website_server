import crypto from "crypto";
import { FastifyReply, FastifyRequest } from "fastify";
import { fmt } from "../../config";
import { CustomException } from "../../exception/custom.exception";
import { NotFoundException } from "../../exception/notfound.exception";
import { BadRequestException } from "../../exception/badrequest.exception";
import {
  extractS3Key,
  getS3ObjectBuffer,
  isS3Configured,
  s3ObjectExists,
  uploadS3Object,
} from "../../services/s3.service";
import { captureRequestError } from "../../utils/error-tracking";
import logger from "../../utils/logger";
import client from "../../utils/prisma";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const sendError = (reply: FastifyReply, error: any) => {
  const formatted = fmt.formatError(error);
  const { status, ...body } = formatted;
  reply.status(status).send(body);
};

function parseDataUrl(dataUrl: string): { mime: string; buffer: Buffer } | null {
  const match = /^data:([^;,]+)(?:;charset=[^;,]+)?(;base64)?,([\s\S]+)$/i.exec(dataUrl);
  if (!match) return null;
  const mime = match[1].toLowerCase();
  const isBase64 = Boolean(match[2]);
  const buffer = isBase64
    ? Buffer.from(match[3], "base64")
    : Buffer.from(decodeURIComponent(match[3]), "utf8");
  return { mime, buffer };
}

function extractViewElements(data: Record<string, any> | null | undefined, view: "front" | "back" | "left" | "right") {
  if (!data) return [];
  const vLayers = data.customization?.views?.[view]?.layers;
  if (Array.isArray(vLayers) && vLayers.length > 0) return vLayers;
  const key = `${view}Elements`;
  return Array.isArray(data[key]) ? data[key] : [];
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function serializeMockupRecord(draft: any, user?: any) {
  const data = (draft.customizationData || {}) as Record<string, any>;
  const frontElements = extractViewElements(data, "front");
  const backElements = extractViewElements(data, "back");
  const leftElements = extractViewElements(data, "left");
  const rightElements = extractViewElements(data, "right");

  const leftPreviewUrl = draft.leftPreviewUrl || data.leftPreviewUrl || null;
  const rightPreviewUrl = draft.rightPreviewUrl || data.rightPreviewUrl || null;
  const bgRemovedLogoUrl = draft.bgRemovedLogoUrl || data.bgRemovedLogoUrl || null;

  return {
    id: draft.id,
    draftUuid: draft.draftUuid,
    userId: draft.userId || null,
    customer: user
      ? {
          id: user.id,
          name: user.name || "",
          email: user.email || "",
          phone: user.phone || "",
          company: user.company || "",
        }
      : null,
    productId: draft.productId || data.productId || null,
    productSlug: draft.productSlug,
    productName: draft.productName,
    colorName: draft.colorName || data.colorName || "Black",
    colorHex: draft.colorHex || data.colorHex || "#1E1E1E",
    selectedColors: draft.selectedColors || data.selectedColors || null,
    printType: draft.printType || data.printType || "Printing",
    companyName: data.companyName || null,
    customText: data.customText || null,
    frontPositionPreset: data.frontPositionPreset || "Left Chest",
    backPositionPreset: data.backPositionPreset || "Upper Back",
    originalLogoUrl: draft.originalLogoUrl || data.originalLogoUrl || null,
    originalLogoKey: draft.originalLogoKey || null,
    bgRemovedLogoUrl,
    bgRemovedLogoKey: draft.bgRemovedLogoKey || null,
    croppedLogoUrl: draft.croppedLogoUrl || data.croppedLogoUrl || null,
    croppedLogoKey: draft.croppedLogoKey || null,
    frontPreviewUrl: draft.frontPreviewUrl || data.frontPreviewUrl || null,
    frontPreviewKey: draft.frontPreviewKey || null,
    backPreviewUrl: draft.backPreviewUrl || data.backPreviewUrl || null,
    backPreviewKey: draft.backPreviewKey || null,
    leftPreviewUrl,
    leftPreviewKey: draft.leftPreviewKey || null,
    rightPreviewUrl,
    rightPreviewKey: draft.rightPreviewKey || null,
    generatedMockupUrl: draft.generatedMockupUrl || data.generatedMockupUrl || null,
    generatedMockupKey: draft.generatedMockupKey || null,
    requiredMockupViews: draft.requiredMockupViews || data.requiredMockupViews || ["front", "back"],
    frontElements,
    backElements,
    leftElements,
    rightElements,
    tipping: data.tipping || null,
    tippingGeometry: data.tippingGeometry || null,
    cropArea: data.cropArea || null,
    cropDimensions: data.cropDimensions || null,
    isCompleted: Boolean(draft.isCompleted),
    status: draft.status,
    downloadCount: Number(draft.downloadCount || 0),
    lastDownloadedAt: draft.lastDownloadedAt || null,
    createdAt: draft.createdAt,
    updatedAt: draft.updatedAt,
  };
}

class MockupsController {
  /**
   * Customer: List completed mockups for the authenticated user ("My Mockups").
   */
  listMyMockups = async (req: FastifyRequest<any>, reply: FastifyReply) => {
    try {
      const userId = req.authUser!.userId;
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const drafts = await (client as any).customizationDraft.findMany({
        where: { userId, isCompleted: true },
        orderBy: { updatedAt: "desc" },
        take: 100,
      });

      const items = drafts.map((d: any) => serializeMockupRecord(d));
      const seenUuids = new Set(items.map((i: any) => i.draftUuid));
      const seenSlugs = new Set(items.map((i: any) => i.productSlug));

      // Include any legacy UserCustomDesign rows that don't have a CustomizationDraft row yet
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const legacyDesigns = await (client as any).userCustomDesign.findMany({
        where: { userId },
        orderBy: { updatedAt: "desc" },
        take: 50,
      });

      for (const ld of legacyDesigns) {
        if (ld.draftUuid && seenUuids.has(ld.draftUuid)) continue;
        if (!ld.draftUuid && seenSlugs.has(ld.productSlug)) continue;
        const data = (ld.customizationData || {}) as Record<string, any>;
        items.push({
          id: ld.id,
          draftUuid: ld.draftUuid || ld.id,
          userId,
          customer: null,
          productId: ld.productId || null,
          productSlug: ld.productSlug,
          productName: ld.productName,
          colorName: ld.colorName || "Black",
          colorHex: ld.colorHex || "#1E1E1E",
          selectedColors: ld.selectedColors || data.selectedColors || null,
          printType: ld.printType || "Printing",
          companyName: ld.companyName || null,
          customText: data.customText || null,
          frontPositionPreset: ld.frontPositionPreset || "Left Chest",
          backPositionPreset: ld.backPositionPreset || "Upper Back",
          originalLogoUrl: ld.originalLogoUrl || null,
          originalLogoKey: null,
          bgRemovedLogoUrl: ld.bgRemovedLogoUrl || data.bgRemovedLogoUrl || null,
          bgRemovedLogoKey: null,
          croppedLogoUrl: ld.croppedLogoUrl || ld.logoUrl || null,
          croppedLogoKey: null,
          frontPreviewUrl: ld.frontPreviewUrl || null,
          frontPreviewKey: null,
          backPreviewUrl: ld.backPreviewUrl || null,
          backPreviewKey: null,
          leftPreviewUrl: ld.leftPreviewUrl || data.leftPreviewUrl || null,
          leftPreviewKey: null,
          rightPreviewUrl: ld.rightPreviewUrl || data.rightPreviewUrl || null,
          rightPreviewKey: null,
          generatedMockupUrl: ld.generatedMockupUrl || data.generatedMockupUrl || null,
          generatedMockupKey: null,
          requiredMockupViews: ["front", "back"],
          frontElements: ld.frontElements || [],
          backElements: ld.backElements || [],
          leftElements: ld.leftElements || [],
          rightElements: ld.rightElements || [],
          tipping: ld.tippingConfig || data.tipping || null,
          tippingGeometry: data.tippingGeometry || null,
          cropArea: data.cropArea || null,
          cropDimensions: data.cropDimensions || null,
          isCompleted: true,
          status: "SAVED",
          downloadCount: Number(ld.downloadCount || 0),
          lastDownloadedAt: ld.lastDownloadedAt || null,
          createdAt: ld.createdAt,
          updatedAt: ld.updatedAt,
        });
      }

      return reply.status(200).send(
        fmt.formatResponse({ mockups: items }, "Customer mockups retrieved")
      );
    } catch (error) {
      captureRequestError(error, req);
      sendError(reply, error);
    }
  };

  /**
   * Customer: Save generated combined mockup to S3 (if provided) and record download in MySQL.
   */
  recordDownload = async (req: FastifyRequest<any>, reply: FastifyReply) => {
    try {
      const userId = req.authUser!.userId;
      const { draftUuid } = (req.params || {}) as { draftUuid: string };
      const b = (req.body || {}) as {
        mockupDataUrl?: string;
        viewType?: string;
        productId?: string | null;
        productSlug?: string;
        productName?: string;
        colorName?: string;
        colorHex?: string;
        frontPreviewUrl?: string | null;
        backPreviewUrl?: string | null;
        leftPreviewUrl?: string | null;
        rightPreviewUrl?: string | null;
        customizationData?: Record<string, any>;
      };

      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      let draft = await (client as any).customizationDraft.findUnique({
        where: { draftUuid },
      });

      if (draft && draft.userId && draft.userId !== userId) {
        throw new CustomException({
          status: 403,
          code: "E403",
          message: "Access denied",
          description: "You do not have permission to download this mockup.",
        });
      }

      const productSlug = draft?.productSlug || b.productSlug || "custom-apparel";
      const productName = draft?.productName || b.productName || "Custom T-Shirt";
      const productScope = productSlug.toLowerCase().replace(/[^a-z0-9_-]+/g, "-") || "general";

      let uploadedMockupUrl: string | null = draft?.generatedMockupUrl || null;
      let uploadedMockupKey: string | null = draft?.generatedMockupKey || null;

      if (b.mockupDataUrl && b.mockupDataUrl.startsWith("data:image/")) {
        const parsed = parseDataUrl(b.mockupDataUrl);
        if (parsed && parsed.buffer.length > 0 && parsed.buffer.length <= 25 * 1024 * 1024 && isS3Configured()) {
          const hash = crypto.createHash("sha256").update(parsed.buffer).digest("hex").slice(0, 16);
          const ext = parsed.mime.includes("jpeg") || parsed.mime.includes("jpg") ? "jpg" : "png";
          const key = `teeszone/customers/${userId}/products/${productScope}/customizations/${draftUuid}/combined-mockup-${hash}.${ext}`;
          try {
            const exists = await s3ObjectExists(key);
            const url = exists
              ? `/api/upload/media/${key}`
              : await uploadS3Object(key, parsed.buffer, parsed.mime);
            if (url) {
              uploadedMockupUrl = url;
              uploadedMockupKey = key;
            }
          } catch (s3Err) {
            logger.warn({ s3Err, draftUuid }, "Failed to upload combined mockup to S3");
          }
        }
      }

      const now = new Date();
      const expiresAt = new Date(now.getTime() + 90 * 24 * 60 * 60 * 1000);
      const viewType = (b.viewType || "combined").slice(0, 32);

      const saved = await client.$transaction(async (tx: any) => {
        if (draft) {
          draft = await tx.customizationDraft.update({
            where: { id: draft.id },
            data: {
              userId,
              isCompleted: true,
              status: draft.status === "ORDERED" ? "ORDERED" : "SAVED",
              ...(uploadedMockupUrl ? { generatedMockupUrl: uploadedMockupUrl } : {}),
              ...(uploadedMockupKey ? { generatedMockupKey: uploadedMockupKey } : {}),
              downloadCount: { increment: 1 },
              lastDownloadedAt: now,
              expiresAt,
            },
          });
        } else {
          draft = await tx.customizationDraft.create({
            data: {
              id: crypto.randomUUID(),
              draftUuid,
              userId,
              productId: b.productId || null,
              productSlug,
              productName,
              colorName: b.colorName || "Black",
              colorHex: b.colorHex || "#1E1E1E",
              customizationData: b.customizationData || {},
              frontPreviewUrl: b.frontPreviewUrl || null,
              backPreviewUrl: b.backPreviewUrl || null,
              leftPreviewUrl: b.leftPreviewUrl || null,
              rightPreviewUrl: b.rightPreviewUrl || null,
              generatedMockupUrl: uploadedMockupUrl,
              generatedMockupKey: uploadedMockupKey,
              isCompleted: true,
              status: "SAVED",
              downloadCount: 1,
              lastDownloadedAt: now,
              expiresAt,
            },
          });
        }

        await tx.userCustomDesign.updateMany({
          where: { userId, OR: [{ draftUuid }, { productSlug }] },
          data: {
            ...(uploadedMockupUrl ? { generatedMockupUrl: uploadedMockupUrl } : {}),
            downloadCount: { increment: 1 },
            lastDownloadedAt: now,
          },
        });

        await tx.mockupDownloadLog.create({
          data: {
            id: crypto.randomUUID(),
            userId,
            draftUuid,
            productId: draft.productId || null,
            productSlug,
            productName,
            viewType,
            mockupUrl: uploadedMockupUrl || draft.frontPreviewUrl || null,
            mockupKey: uploadedMockupKey || draft.frontPreviewKey || null,
          },
        });

        return draft;
      });

      return reply.status(200).send(
        fmt.formatResponse(
          {
            mockup: serializeMockupRecord(saved),
            savedToMyMockups: true,
          },
          "Mockup saved to My Mockups and download recorded"
        )
      );
    } catch (error) {
      captureRequestError(error, req);
      sendError(reply, error);
    }
  };

  /**
   * Stream a single mockup asset with Content-Disposition: attachment for clean browser downloads.
   */
  downloadAssetFile = async (req: FastifyRequest<any>, reply: FastifyReply) => {
    try {
      const { draftUuid, kind } = (req.params || {}) as { draftUuid: string; kind: string };
      const authUserId = req.authUser?.userId;
      if (!authUserId) {
        throw new CustomException({ status: 401, code: "E401", message: "Authentication required" });
      }

      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const draft = await (client as any).customizationDraft.findUnique({ where: { draftUuid } });
      if (!draft) {
        throw new NotFoundException({ message: "Mockup not found" });
      }

      if (draft.userId !== authUserId) {
        const user = await client.user.findUnique({ where: { id: authUserId }, select: { role: true } });
        if (user?.role !== "ADMIN") {
          throw new CustomException({ status: 403, code: "E403", message: "Access denied" });
        }
      }

      const data = (draft.customizationData || {}) as Record<string, any>;
      const urlMap: Record<string, string | null> = {
        front: draft.frontPreviewKey || draft.frontPreviewUrl || data.frontPreviewUrl || null,
        back: draft.backPreviewKey || draft.backPreviewUrl || data.backPreviewUrl || null,
        left: draft.leftPreviewKey || draft.leftPreviewUrl || data.leftPreviewUrl || null,
        right: draft.rightPreviewKey || draft.rightPreviewUrl || data.rightPreviewUrl || null,
        combined: draft.generatedMockupKey || draft.generatedMockupUrl || data.generatedMockupUrl || null,
        original: draft.originalLogoKey || draft.originalLogoUrl || data.originalLogoUrl || null,
        cropped: draft.croppedLogoKey || draft.croppedLogoUrl || data.croppedLogoUrl || null,
        bgRemoved: draft.bgRemovedLogoKey || draft.bgRemovedLogoUrl || data.bgRemovedLogoUrl || null,
      };

      const target = urlMap[kind];
      if (!target) {
        throw new NotFoundException({ message: `No ${kind} asset available for this mockup` });
      }

      const s3Key = extractS3Key(target) || (target.startsWith("teeszone") ? target : null);
      const safeSlug = String(draft.productSlug || "mockup").replace(/[^a-z0-9_-]+/gi, "-");

      if (s3Key && isS3Configured()) {
        const obj = await getS3ObjectBuffer(s3Key);
        if (obj?.buffer) {
          const ext = s3Key.split(".").pop() || "png";
          reply.header("Content-Type", obj.contentType || "image/png");
          reply.header("Content-Disposition", `attachment; filename="${safeSlug}-${kind}.${ext}"`);
          return reply.send(obj.buffer);
        }
      }

      if (target.startsWith("data:image/")) {
        const parsed = parseDataUrl(target);
        if (parsed) {
          const ext = parsed.mime.includes("jpeg") ? "jpg" : parsed.mime.includes("svg") ? "svg" : "png";
          reply.header("Content-Type", parsed.mime);
          reply.header("Content-Disposition", `attachment; filename="${safeSlug}-${kind}.${ext}"`);
          return reply.send(parsed.buffer);
        }
      }

      throw new BadRequestException({ message: "Asset is stored externally and cannot be streamed directly" });
    } catch (error) {
      captureRequestError(error, req);
      sendError(reply, error);
    }
  };

  /**
   * Admin: List, search, filter, and aggregate all customer mockups from MySQL.
   */
  adminListMockups = async (req: FastifyRequest<any>, reply: FastifyReply) => {
    try {
      const q = (req.query || {}) as {
        search?: string;
        productSlug?: string;
        customerId?: string;
        status?: "all" | "completed" | "pending";
        dateFrom?: string;
        dateTo?: string;
        page?: string;
        limit?: string;
      };

      const page = Math.max(1, Number(q.page || 1) || 1);
      const limit = Math.min(100, Math.max(1, Number(q.limit || 25) || 25));
      const search = (q.search || "").trim().toLowerCase();

      // Build where filters
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const where: Record<string, any> = {};
      if (q.status === "completed") {
        where.isCompleted = true;
      } else if (q.status === "pending") {
        where.isCompleted = false;
      }
      if (q.productSlug && q.productSlug !== "all") {
        where.productSlug = q.productSlug;
      }
      if (q.customerId && q.customerId !== "all") {
        where.userId = q.customerId;
      }
      if (q.dateFrom || q.dateTo) {
        where.createdAt = {};
        if (q.dateFrom) {
          const d = new Date(q.dateFrom);
          if (!Number.isNaN(d.getTime())) where.createdAt.gte = d;
        }
        if (q.dateTo) {
          const d = new Date(q.dateTo);
          if (!Number.isNaN(d.getTime())) {
            d.setHours(23, 59, 59, 999);
            where.createdAt.lte = d;
          }
        }
      }

      // Fetch all drafts + users for accurate statistics and customer search
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const allDrafts = await (client as any).customizationDraft.findMany({
        orderBy: { updatedAt: "desc" },
        take: 1000,
      });

      const userIds = Array.from(
        new Set(allDrafts.map((d: any) => d.userId).filter(Boolean))
      ) as string[];
      const users = userIds.length
        ? await client.user.findMany({
            where: { id: { in: userIds } },
            select: { id: true, name: true, email: true, phone: true, company: true },
          })
        : [];
      const userMap = new Map(users.map((u) => [u.id, u]));

      // Compute accurate global stats from MySQL rows
      let completedCount = 0;
      let pendingCount = 0;
      let totalDownloads = 0;
      const customerStatsMap = new Map<
        string,
        {
          customerId: string;
          name: string;
          email: string;
          totalCount: number;
          completedCount: number;
          pendingCount: number;
        }
      >();
      const productMap = new Map<string, string>();

      for (const d of allDrafts) {
        if (d.isCompleted) completedCount++;
        else pendingCount++;
        totalDownloads += Number(d.downloadCount || 0);

        if (d.productSlug) {
          productMap.set(d.productSlug, d.productName || d.productSlug);
        }

        const custKey = d.userId || "guest";
        const u = d.userId ? userMap.get(d.userId) : null;
        const entry = customerStatsMap.get(custKey) || {
          customerId: custKey,
          name: u?.name || (d.userId ? "Customer" : "Guest Session"),
          email: u?.email || "—",
          totalCount: 0,
          completedCount: 0,
          pendingCount: 0,
        };
        entry.totalCount += 1;
        if (d.isCompleted) entry.completedCount += 1;
        else entry.pendingCount += 1;
        customerStatsMap.set(custKey, entry);
      }

      // Filter drafts matching query params
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const filtered = allDrafts.filter((d: any) => {
        if (q.status === "completed" && !d.isCompleted) return false;
        if (q.status === "pending" && d.isCompleted) return false;
        if (q.productSlug && q.productSlug !== "all" && d.productSlug !== q.productSlug) return false;
        if (q.customerId && q.customerId !== "all" && (d.userId || "guest") !== q.customerId) {
          return false;
        }
        if (where.createdAt?.gte && new Date(d.createdAt) < where.createdAt.gte) return false;
        if (where.createdAt?.lte && new Date(d.createdAt) > where.createdAt.lte) return false;

        if (search) {
          const u = d.userId ? userMap.get(d.userId) : null;
          const haystack = [
            d.productName,
            d.productSlug,
            d.colorName,
            d.draftUuid,
            u?.name,
            u?.email,
            u?.company,
            d.customizationData?.companyName,
          ]
            .filter(Boolean)
            .join(" ")
            .toLowerCase();
          if (!haystack.includes(search)) return false;
        }
        return true;
      });

      const total = filtered.length;
      const offset = (page - 1) * limit;
      const pageRows = filtered.slice(offset, offset + limit);
      const items = pageRows.map((d: any) =>
        serializeMockupRecord(d, d.userId ? userMap.get(d.userId) : null)
      );

      return reply.status(200).send(
        fmt.formatResponse(
          {
            stats: {
              totalMockups: allDrafts.length,
              completedCount,
              pendingCount,
              totalDownloads,
              uniqueCustomers: customerStatsMap.size,
            },
            perCustomerCounts: Array.from(customerStatsMap.values()).sort(
              (a, b) => b.totalCount - a.totalCount
            ),
            filterOptions: {
              products: Array.from(productMap.entries()).map(([slug, name]) => ({ slug, name })),
              customers: Array.from(customerStatsMap.values()).map((c) => ({
                id: c.customerId,
                name: c.name,
                email: c.email,
              })),
            },
            items,
            total,
            page,
            limit,
          },
          "Admin mockups retrieved"
        )
      );
    } catch (error) {
      captureRequestError(error, req);
      sendError(reply, error);
    }
  };

  /**
   * Admin: Detailed view of a single mockup + download logs.
   */
  adminGetMockup = async (req: FastifyRequest<any>, reply: FastifyReply) => {
    try {
      const { draftUuid } = (req.params || {}) as { draftUuid: string };
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const draft = await (client as any).customizationDraft.findUnique({
        where: { draftUuid },
      });
      if (!draft) {
        throw new NotFoundException({ message: "Mockup record not found" });
      }
      const user = draft.userId
        ? await client.user.findUnique({
            where: { id: draft.userId },
            select: { id: true, name: true, email: true, phone: true, company: true },
          })
        : null;
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const downloadLogs = await (client as any).mockupDownloadLog.findMany({
        where: { draftUuid },
        orderBy: { createdAt: "desc" },
        take: 50,
      });

      return reply.status(200).send(
        fmt.formatResponse(
          {
            mockup: serializeMockupRecord(draft, user),
            downloadLogs,
          },
          "Mockup details retrieved"
        )
      );
    } catch (error) {
      captureRequestError(error, req);
      sendError(reply, error);
    }
  };
}

export default new MockupsController();
