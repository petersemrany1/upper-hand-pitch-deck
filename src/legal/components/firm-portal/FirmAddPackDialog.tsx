import { useState } from "react";
import { packRequestSizes, type PackRequestSize } from "@/legal/lib/firm-pack-orders";
import { packRequestDraft } from "@/legal/lib/firm-pack-orders.functions";
import { Button } from "@/legal/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/legal/components/ui/dialog";

export function FirmAddPackDialog({ balance, onClose }: { balance: number; onClose: () => void }) {
  const [quantity, setQuantity] = useState<PackRequestSize>(10);

  return (
    <Dialog open onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent className="bold-portal firm-portal-ui portal-dialog">
        <DialogHeader>
          <DialogTitle>Request a credit pack</DialogTitle>
          <DialogDescription>
            You have {balance} {balance === 1 ? "credit" : "credits"} available. BOLD will confirm
            the price and add credits after payment.
          </DialogDescription>
        </DialogHeader>
        <div className="grid grid-cols-2 gap-2" role="group" aria-label="Pack sizes">
          {packRequestSizes.map((size) => (
            <Button
              key={size}
              type="button"
              variant={quantity === size ? "default" : "outline"}
              aria-pressed={quantity === size}
              onClick={() => setQuantity(size)}
            >
              {size} credits
            </Button>
          ))}
        </div>
        <p className="text-sm leading-relaxed text-muted-foreground">
          Open the draft in your email app, add your firm’s name and send it to peter@gobold.com.au.
          This request won’t take payment or change your balance.
        </p>
        <DialogFooter>
          <Button type="button" variant="outline" onClick={onClose}>Cancel</Button>
          <Button asChild><a href={packRequestDraft(quantity)}>Open email draft</a></Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
