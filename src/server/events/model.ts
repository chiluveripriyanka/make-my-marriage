import "server-only";
import mongoose, { Schema, type InferSchemaType, type Model } from "mongoose";
import { eventTypes } from "./schema";

const schema = new Schema({
  weddingId: { type: Schema.Types.ObjectId, required: true },
  name: { type: String, required: true, maxlength: 120 },
  type: { type: String, enum: eventTypes, required: true },
  startsAt: { type: Date, required: true },
  endsAt: { type: Date, default: null },
  venueName: { type: String, default: "", maxlength: 180 },
  address: { type: String, default: "", maxlength: 500 },
  description: { type: String, default: "", maxlength: 500 },
  archivedAt: { type: Date, default: null },
}, { timestamps: true, collection: "events" });
schema.index({ weddingId: 1, archivedAt: 1, startsAt: 1 });
export const EventModel = (mongoose.models.WeddingEvent as Model<InferSchemaType<typeof schema>>) || mongoose.model("WeddingEvent", schema);
