export const whole = new Intl.NumberFormat("en-US", {
  style: "currency",
  currency: "USD",
  maximumFractionDigits: 0,
});
export const cents = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });
export type By = "divisions" | "people" | "models";
