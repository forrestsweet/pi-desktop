import {
  type PendingAttachment,
  SimpleImageAttachmentAdapter,
} from "@assistant-ui/react";

export class PiImageAttachmentAdapter extends SimpleImageAttachmentAdapter {
  override async add(state: { file: File }): Promise<PendingAttachment> {
    const attachment = await super.add(state);
    return { ...attachment, id: crypto.randomUUID() };
  }
}
