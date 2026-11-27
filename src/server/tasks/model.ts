import "server-only";
import mongoose, { Schema, type InferSchemaType, type Model } from "mongoose";
import { priorities, statuses } from "./schema";
const schema = new Schema({
  weddingId: { type: Schema.Types.ObjectId, required: true },
  title: { type: String, required: true, maxlength: 120 },
  description: { type: String, default: "", maxlength: 1000 },
  eventId: { type: Schema.Types.ObjectId, default: null },
  assignedMembershipId: { type: Schema.Types.ObjectId, default: null },
  dueDate: { type: Date, default: null },
  priority: { type: String, enum: priorities, default: "MEDIUM", required: true },
  status: { type: String, enum: statuses, default: "TODO", required: true },
  completedAt: { type: Date, default: null },
}, { timestamps: true, collection: "tasks" });
schema.index({ weddingId: 1, status: 1 });
schema.index({ weddingId: 1, dueDate: 1 });
schema.index({ weddingId: 1, assignedMembershipId: 1, status: 1 });
schema.index({ weddingId: 1, eventId: 1 });
export const TaskModel = (mongoose.models.WeddingTask as Model<InferSchemaType<typeof schema>>) || mongoose.model("WeddingTask", schema);
