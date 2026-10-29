import { z } from "zod";

export const searchResponseSchema = z.object({
  places: z
    .array(
      z.object({
        id: z.string().min(1),
        displayName: z.object({ text: z.string() }),
        formattedAddress: z.string().nullish(),
        location: z.object({ latitude: z.number(), longitude: z.number() }),
        primaryType: z.string().nullish(),
        types: z.array(z.string()).nullish(),
        businessStatus: z.string().nullish(),
      }),
    )
    .nullish(),
});

export const detailsResponseSchema = z.object({
  id: z.string().nullish(),
  rating: z.number().nullish(),
  userRatingCount: z.number().nullish(),
  priceLevel: z.string().nullish(),
  primaryType: z.string().nullish(),
  types: z.array(z.string()).nullish(),
  googleMapsUri: z.string().nullish(),
  businessStatus: z.string().nullish(),
});

export const lookupResponseSchema = z.object({
  id: z.string().min(1).nullish(),
  displayName: z.object({ text: z.string() }),
  formattedAddress: z.string().nullish(),
  location: z.object({ latitude: z.number(), longitude: z.number() }),
  primaryType: z.string().nullish(),
  types: z.array(z.string()).nullish(),
  businessStatus: z.string().nullish(),
});
