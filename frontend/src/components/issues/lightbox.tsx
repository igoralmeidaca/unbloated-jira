import { Download } from "lucide-react"
import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { attachmentPath } from "@/lib/api"
import type { Attachment } from "@/lib/types"

export const previewable = (type: string) =>
  /^image\/(png|jpeg|gif|webp|avif|bmp)$/.test(type)

export function Lightbox({
  attachment,
  close,
}: {
  attachment?: Attachment
  close: () => void
}) {
  return (
    <Dialog
      open={Boolean(attachment)}
      onOpenChange={(open) => {
        if (!open) close()
      }}
    >
      <DialogContent className="max-h-[95svh] w-fit max-w-[95vw] overflow-y-auto sm:max-w-[90vw]">
        <DialogHeader>
          <DialogTitle className="pr-6">{attachment?.filename}</DialogTitle>
          <DialogDescription className="sr-only">
            Image preview
          </DialogDescription>
        </DialogHeader>
        {attachment && (
          <>
            <img
              className="mx-auto max-h-[82svh] max-w-[85vw] rounded-lg object-contain"
              src={attachmentPath(attachment.id)}
              alt={attachment.filename}
            />
            <DialogFooter>
              <Button asChild variant="outline">
                <a
                  href={attachmentPath(attachment.id, "?download=true")}
                  download={attachment.filename}
                >
                  <Download data-icon="inline-start" />
                  Download
                </a>
              </Button>
            </DialogFooter>
          </>
        )}
      </DialogContent>
    </Dialog>
  )
}
