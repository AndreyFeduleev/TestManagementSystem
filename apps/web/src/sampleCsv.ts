export const SAMPLE_CSV = [
  'code,kind,suite_path,title,priority,tags,step_section,step_action,step_expected',
  ',case,Авторизация / Вход,Успешный вход по email,critical,smoke;auth,,Открыть форму входа,Форма отображается',
  ',,,,,,,,Ввести валидный email и пароль,Открывается список проектов',
  ',checklist,Релиз / Smoke,Быстрый smoke-чек-лист,high,smoke,Шапка,Логотип и переключатель RU/EN видны,Ошибок в консоли нет',
  ',,,,,,Подвал,Отображается актуальная версия,v0.2.1',
].join('\n');
