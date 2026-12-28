import { FastifyReply, FastifyRequest } from "fastify";
import crypto from "crypto";
import { fmt } from "../../config";
import { captureRequestError } from "../../utils/error-tracking";
import client from "../../utils/prisma";
import tippingService from "../../services/tipping.service";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const sendError = (reply: FastifyReply, error: any) => {
  const formatted = fmt.formatError(error);
  const { status, ...body } = formatted;
  reply.status(status).send(body);
};

class CartController {
  getMyCart = async (req: FastifyRequest<any>, reply: FastifyReply) => {
    try {
      const userId = req.authUser!.userId;
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const items = await (client as any).userCartItem.findMany({
        where: { userId },
        orderBy: { createdAt: "asc" },
      });

      const formatted = items.map((i: any) => ({
        key: i.itemKey,
        draftUuid: i.draftUuid || undefined,
        slug: i.slug,
        name: i.name,
        image: i.image,
        colorName: i.colorName,
        colorHex: i.colorHex,
        size: i.size,
        qty: i.qty,
        customNote: i.customNote || "",
        frontPreviewUrl: i.frontPreviewUrl || undefined,
        backPreviewUrl: i.backPreviewUrl || undefined,
        frontLogoUrl: i.frontLogoUrl || undefined,
        backLogoUrl: i.backLogoUrl || undefined,
        customDesign: i.customDesign || undefined,
      }));

      reply.status(200).send(fmt.formatResponse({ items: formatted }, "User cart retrieved"));
    } catch (error) {
      captureRequestError(error, req);
      sendError(reply, error);
    }
  };

  syncCart = async (req: FastifyRequest<any>, reply: FastifyReply) => {
    try {
      const userId = req.authUser!.userId;
      const { items } = (req.body || {}) as any;

      const qtyByGroup = new Map<string, number>();
      for (const item of items || []) {
        const gKey = String(item?.draftUuid || item?.slug || "");
        qtyByGroup.set(gKey, (qtyByGroup.get(gKey) || 0) + Math.max(0, Number(item?.qty) || 0));
      }

      for (const item of items || []) {
        if (item?.customDesign?.tipping) {
          await tippingService.validateCustomerTippingPayload(
            item.customDesign.tipping,
            item.slug
          );
        }
        if (item?.customDesign) {
          const gKey = String(item?.draftUuid || item?.slug || "");
          await tippingService.validateEmbroiderySelection(
            item.slug,
            item.customDesign,
            qtyByGroup.get(gKey) || Number(item.qty) || 0
          );
        }
      }

      // Replace user's cart transactionally
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      await (client as any).$transaction([
        (client as any).userCartItem.deleteMany({ where: { userId } }),
        ...(items || []).map((i: any) =>
          (client as any).userCartItem.create({
            data: {
              id: crypto.randomUUID(),
              userId,
              itemKey: i.key,
              draftUuid: i.draftUuid || null,
              slug: i.slug,
              name: i.name,
              image: i.image,
              colorName: i.colorName,
              colorHex: i.colorHex,
              size: i.size,
              qty: i.qty,
              customNote: i.customNote || null,
              frontPreviewUrl: i.frontPreviewUrl || null,
              backPreviewUrl: i.backPreviewUrl || null,
              frontLogoUrl: i.frontLogoUrl || null,
              backLogoUrl: i.backLogoUrl || null,
              customDesign: i.customDesign || null,
            },
          })
        ),
      ]);

      // Mark any linked drafts as CART so they are preserved
      const draftUuids = Array.from(
        new Set((items || []).map((i: any) => i.draftUuid).filter(Boolean))
      ) as string[];
      if (draftUuids.length > 0) {
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        await (client as any).customizationDraft.updateMany({
          where: { userId, draftUuid: { in: draftUuids }, status: { not: "ORDERED" } },
          data: { status: "CART" },
        });
      }

      reply.status(200).send(fmt.formatResponse({ success: true, count: (items || []).length }, "Cart synced"));
    } catch (error) {
      captureRequestError(error, req);
      sendError(reply, error);
    }
  };

  updateQty = async (req: FastifyRequest<any>, reply: FastifyReply) => {
    try {
      const userId = req.authUser!.userId;
      const { key, qty } = (req.body || {}) as any;

      if (qty <= 0) {
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        await (client as any).userCartItem.deleteMany({
          where: { userId, itemKey: key },
        });
      } else {
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        await (client as any).userCartItem.updateMany({
          where: { userId, itemKey: key },
          data: { qty },
        });
      }

      reply.status(200).send(fmt.formatResponse({ key, qty }, "Cart quantity updated"));
    } catch (error) {
      captureRequestError(error, req);
      sendError(reply, error);
    }
  };

  removeItem = async (req: FastifyRequest<any>, reply: FastifyReply) => {
    try {
      const userId = req.authUser!.userId;
      const { key } = (req.body || {}) as any;

      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      await (client as any).userCartItem.deleteMany({
        where: { userId, itemKey: key },
      });

      reply.status(200).send(fmt.formatResponse({ key, removed: true }, "Item removed from cart"));
    } catch (error) {
      captureRequestError(error, req);
      sendError(reply, error);
    }
  };

  clearCart = async (req: FastifyRequest<any>, reply: FastifyReply) => {
    try {
      const userId = req.authUser!.userId;
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      await (client as any).userCartItem.deleteMany({ where: { userId } });
      reply.status(200).send(fmt.formatResponse({ cleared: true }, "Cart cleared"));
    } catch (error) {
      captureRequestError(error, req);
      sendError(reply, error);
    }
  };
}

export default new CartController();
