import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import api from "../services/api";
import { getErrorMessage } from "../lib/errors";

// One POST to a bulk endpoint. Shows a toast when everything worked, or hands back the result so the page can open
// the "some rows were skipped" dialog. `invalidate` lists the query keys to refetch afterwards.
//
//   const bulk = useBulkMutation({ url: "/employees/bulk", invalidate: [["employees"]] });
//   bulk.run({ action: "deactivate", ...selection.target() }, { onDone: selection.clear });
//   <BulkResultDialog result={bulk.result} onClose={bulk.clearResult} />
export function useBulkMutation({ url, invalidate = [] }) {
  const queryClient = useQueryClient();
  const [result, setResult] = useState(null);

  const mutation = useMutation({
    mutationFn: async (body) => (await api.post(url, body)).data,
    onSettled: () => invalidate.forEach((queryKey) => queryClient.invalidateQueries({ queryKey })),
  });

  // onDone(result) runs after a successful request; onSettled() after success or failure (close a confirm dialog here)
  const run = (body, { onDone, onSettled } = {}) =>
    mutation.mutate(body, {
      onSettled: () => onSettled?.(),
      onSuccess: (data) => {
        onDone?.(data);
        if (data.skipped.length > 0) setResult(data);
        else if (data.succeeded.length === 0) toast.info("Nothing to change");
        else toast.success(data.message);
      },
      onError: (err) => toast.error(getErrorMessage(err, "The bulk action failed")),
    });

  return { run, isPending: mutation.isPending, pendingAction: mutation.isPending ? mutation.variables?.action : null, result, clearResult: () => setResult(null) };
}
