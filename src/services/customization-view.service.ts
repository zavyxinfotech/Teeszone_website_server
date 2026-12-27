import { Prisma } from "@prisma/client";
import client from "../utils/prisma";
import { TSHIRT_VIEWS, type TshirtViewType } from "./tshirt-color.service";

export interface ViewCustomizationPayload {
  elements: unknown[];
  positionPreset?: string | null;
  printType?: string | null;
  previewUrl?: string | null;
  garmentImageUrl?: string | null;
}

class CustomizationViewService {
  async saveViewsForCustomization(
    customizationId: string,
    customizationData: Record<string, unknown>,
    tx?: Prisma.TransactionClient
  ): Promise<void> {
    if (!customizationId) return;
    const db = tx || client;

    const structuredViews = (
      (customizationData.customization as Record<string, unknown> | undefined)?.views as
        | Record<string, { layers?: unknown[] }>
        | undefined
    ) || {};

    const resolveLayers = (flatKey: string, viewKey: TshirtViewType): unknown[] => {
      if (Array.isArray(structuredViews[viewKey]?.layers)) {
        return structuredViews[viewKey]!.layers!;
      }
      const flatVal = customizationData[flatKey];
      return Array.isArray(flatVal) ? flatVal : [];
    };

    const sideMap: Record<TshirtViewType, ViewCustomizationPayload> = {
      front: {
        elements: resolveLayers("frontElements", "front"),
        positionPreset: (customizationData.frontPositionPreset as string) || null,
        printType: (customizationData.printType as string) || null,
        previewUrl: (customizationData.frontPreviewUrl as string) || null,
        garmentImageUrl: (customizationData.garmentImageFront as string) || null,
      },
      back: {
        elements: resolveLayers("backElements", "back"),
        positionPreset: (customizationData.backPositionPreset as string) || null,
        printType: (customizationData.printType as string) || null,
        previewUrl: (customizationData.backPreviewUrl as string) || null,
        garmentImageUrl: (customizationData.garmentImageBack as string) || null,
      },
      left: {
        elements: resolveLayers("leftElements", "left"),
        positionPreset: "Left Hand",
        printType: (customizationData.printType as string) || null,
        previewUrl: (customizationData.leftPreviewUrl as string) || null,
        garmentImageUrl: (customizationData.garmentImageLeft as string) || null,
      },
      right: {
        elements: resolveLayers("rightElements", "right"),
        positionPreset: "Right Hand",
        printType: (customizationData.printType as string) || null,
        previewUrl: (customizationData.rightPreviewUrl as string) || null,
        garmentImageUrl: (customizationData.garmentImageRight as string) || null,
      },
    };

    for (const viewType of TSHIRT_VIEWS) {
      await db.customizationViewData.upsert({
        where: {
          customizationId_viewType: {
            customizationId,
            viewType,
          },
        },
        update: {
          customizationJson: sideMap[viewType] as unknown as Prisma.InputJsonValue,
        },
        create: {
          customizationId,
          viewType,
          customizationJson: sideMap[viewType] as unknown as Prisma.InputJsonValue,
        },
      });
    }
  }

  async getViewsForCustomization(
    customizationId: string
  ): Promise<Partial<Record<TshirtViewType, ViewCustomizationPayload>>> {
    if (!customizationId) return {};
    const rows = await client.customizationViewData.findMany({
      where: { customizationId },
    });
    const out: Partial<Record<TshirtViewType, ViewCustomizationPayload>> = {};
    for (const r of rows) {
      if (TSHIRT_VIEWS.includes(r.viewType as TshirtViewType)) {
        out[r.viewType as TshirtViewType] = r.customizationJson as unknown as ViewCustomizationPayload;
      }
    }
    return out;
  }
}

export default new CustomizationViewService();
