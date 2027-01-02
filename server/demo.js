export const demo = {
  'src/discount.js': 'export function discount(price) {\n  return price * 0.9;\n}\n',
  'src/cart.js':
    'import { discount as applyDiscount } from "./discount.js";\n\nexport function cartTotal(price) {\n  return applyDiscount(price);\n}\n',
  'src/checkout.js':
    'import { cartTotal } from "./cart.js";\n\nexport function checkout(price) {\n  return cartTotal(price);\n}\n',
  'src/format.js': 'export function formatPrice(price) {\n  return "₹" + price.toFixed(2);\n}\n',
};
export const demoChange =
  'export function discount(price, rate) {\n  return price * (1 - rate);\n}\n';
