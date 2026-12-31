import { PdfDocument } from "@/components/review/pdf/PdfDocument";
import { type PdfDocumentHandle, type PdfSelection } from "@/components/review/pdf/pdf-document-types";
import { Button } from "@/components/ui/Button";
import { api } from "@/lib/api";
import { Edit3 } from "lucide-react";
import { useMemo } from "react";
import type { Passage } from "./grid-review-types";

export function PdfPane({
  pdfRef,
  spaceId,
  artifactId,
  page,
  passage,
  target,
  onFound,
  canUse,
  onUse,
}: {
  pdfRef: React.RefObject<PdfDocumentHandle | null>;
  spaceId: string;
  artifactId: string;
  page: number | null;
  passage: Passage | null;
  target: string;
  onFound: (found: boolean) => void;
  canUse: boolean;
  onUse: (s: PdfSelection) => void;
}) {
  const url = useMemo(() => api.artifactContentUrl(artifactId), [artifactId]);
  const quotes = useMemo(
    () =>
      (passage?.others ?? [])
        .filter((e) => e.quote && !e.missing)
        .map((e) => ({ quote: e.quote!, page: e.page, active: e === passage?.evidence })),
    [passage],
  );

  return (
    <PdfDocument
      ref={pdfRef}
      url={url}
      spaceId={spaceId}
      artifactId={artifactId}
      page={page}
      target={target}
      quotes={quotes}
      onQuoteFound={onFound}
      selectionAction={
        canUse
          ? (s, done) => (
              <Button
                size="sm"
                variant="accent"
                onClick={() => {
                  onUse(s);
                  done();
                }}
              >
                <Edit3 size={12} /> Use as the answer
              </Button>
            )
          : undefined
      }
    />
  );
}
