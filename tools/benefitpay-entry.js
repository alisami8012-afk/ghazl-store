// يجمع زر BenefitPay الرسمي من Tap (مكتوب بـ React) في ملف واحد للمتجر:
//   npm run build:benefitpay  →  public/vendor/benefitpay.js
// الاستخدام في المتصفح: window.GhazlBenefitPay.render(props, elementId) و .unmount()
import { render } from '@tap-payments/benefit-pay-button/build/features/BenefitPay/BenefitPay.js';
let inst = null;
window.GhazlBenefitPay = {
  render(props, elementId) { if (inst && inst.unmount) inst.unmount(); inst = render(props, elementId); return inst; },
  unmount() { if (inst && inst.unmount) inst.unmount(); inst = null; },
};
