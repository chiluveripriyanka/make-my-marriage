import "server-only";
import mongoose, { Schema, type InferSchemaType, type Model } from "mongoose";
import { guestSides } from "./schema";

// This increment records individuals; familyGroup is a label, not a party capacity.
const schema = new Schema({
  weddingId: { type: Schema.Types.ObjectId, required: true },
  name: { type: String, required: true, maxlength: 120 },
  phone: { type: String, default: "", maxlength: 30 },
  email: { type: String, default: "", maxlength: 254 },
  side: { type: String, enum: guestSides, required: true },
  familyGroup: { type: String, default: "", maxlength: 120 },
  invitedEventIds: { type: [Schema.Types.ObjectId], default: [] },
}, { timestamps: true, collection: "guests" });
schema.index({ weddingId: 1, name: 1 });
schema.index({ weddingId: 1, side: 1 });
schema.index({ weddingId: 1, invitedEventIds: 1 });
export const GuestModel = (mongoose.models.WeddingGuest as Model<InferSchemaType<typeof schema>>) || mongoose.model("WeddingGuest", schema);
