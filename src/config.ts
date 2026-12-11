// Загальні налаштування сайту.

/** Показувати таблицю ретробонусів. Вимкнути (false), якщо програму на 2027 не продовжать. */
export const SHOW_RETROBONUS = true;

export const MANAGER = {
  name: 'Тетяна',
  phone: '+380 77 110 01 70',
  phoneHref: 'tel:+380771100170',
};

/**
 * Адреса Google Apps Script, куди надсилаються заявки (integrations/apps-script.gs).
 * Змінна PUBLIC_FORM_ENDPOINT у Cloudflare, якщо задана, має пріоритет.
 * Адреса не секретна: її однаково видно в коді сторінки.
 */
export const FORM_ENDPOINT: string =
  import.meta.env.PUBLIC_FORM_ENDPOINT ||
  'https://script.google.com/macros/s/AKfycbyZYUb8mK8Ws7kh2no_RaUH1BcGHpCUGGM6ItQnoggYTFpzqa_8-oHlZBRekbquTfjdiA/exec';
