import React, { createContext, useContext, useState } from 'react';
import { ApiError } from './api';
import type { AutomationStatus, Priority, TestItemStatus, UserRole } from './types';

export type Lang = 'ru' | 'en';

export const DICT = {
  ru: {
    brand: 'Testfed',
    projects: 'Проекты',
    settings: 'Настройки',
    logout: 'Выйти',
    loading: 'Загрузка...',
    save: 'Сохранить',
    savedFeedback: 'Сохранено ✓',
    cancel: 'Отмена',
    create: 'Создать',
    edit: 'Изменить',
    copy: 'Копировать',
    delete: 'Удалить',
    restore: 'Восстановить',
    purge: 'Удалить навсегда',
    close: 'Закрыть',
    search: 'Поиск по коду или названию...',
    // Auth
    setupTitle: 'Первичная настройка администратора',
    setupSubtitle: 'Создайте первого администратора для запуска в многопользовательском режиме.',
    loginTitle: 'Вход в Testfed',
    email: 'Email',
    password: 'Пароль',
    displayName: 'Имя',
    signIn: 'Войти',
    createAdmin: 'Создать администратора',
    // Projects
    newProject: 'Новый проект',
    projectKey: 'Код проекта (префикс тестов)',
    projectKeyPlaceholder: 'Например: WEB, IOS, API',
    projectKeyHint: '2–12 латинских букв/цифр. Будет подставляться в номера тестов: WEB-1, WEB-2…',
    projectName: 'Название проекта',
    projectNamePlaceholder: 'Например: Веб-приложение магазина',
    projectDesc: 'Описание (необязательно)',
    projectDescPlaceholder: 'Кратко: что тестируется в этом проекте',
    repository: 'Библиотека',
    testRuns: 'Прогоны',
    casesCount: 'Кейсов',
    checklistsCount: 'Чек-листов',
    activeRuns: 'Активных прогонов',
    onboardingTitle: 'Добро пожаловать в Testfed',
    onboardingSubtitle:
      'Создайте первый проект, чтобы организовать тест-кейсы, чек-листы и прогоны.',
    onboardingStep1: '1. Создайте проект и задайте короткий код для нумерации тестов (например, WEB).',
    onboardingStep2: '2. Добавьте тест-кейсы, чек-листы или импортируйте готовый файл (CSV, JSON или Excel XLSX).',
    onboardingStep3: '3. Запустите прогон и отмечайте результаты на ПК или смартфоне.',
    createFirstProject: 'Создать первый проект',
    // Repository
    suites: 'Разделы',
    allItems: 'Все элементы',
    rootItems: 'Без раздела',
    trash: 'Корзина',
    trashBannerTitle: 'Режим корзины: здесь находятся удалённые тесты',
    trashBannerHint: 'Вы можете восстановить нужный тест или удалить его безвозвратно.',
    backToActive: 'Вернуться к активным',
    newSuite: 'Новый раздел',
    newSuiteLabel: 'Название раздела',
    newSuiteDesc: 'Разделы помогают сгруппировать тесты по модулям (например, Авторизация).',
    newCase: '+ Тест-кейс',
    newChecklist: '+ Чек-лист',
    importCsv: 'Импорт',
    exportLabel: 'Экспорт:',
    exportCsv: 'CSV',
    startRun: 'Запустить прогон',
    startRunLabel: 'Название прогона',
    startRunDesc: 'В прогон попадут активные тесты из выбранного раздела (или всего проекта).',
    allKinds: 'Все типы',
    kindCase: 'Тест-кейс',
    kindChecklist: 'Чек-лист',
    allPriorities: 'Все приоритеты',
    allTags: 'Все теги',
    stepsCount: 'шагов',
    itemsCount: 'пунктов',
    emptyRepoFiltered: 'По выбранным фильтрам ничего не найдено.',
    emptyRepoTitle: 'В библиотеке пока нет тестов',
    emptyRepoHint:
      'Тест-кейс подходит для пошаговых сценариев, а чек-лист — для быстрой проверки списка пунктов.',
    copySuite: 'Копировать ветку',
    renameSuite: 'Переименовать раздел',
    // Editor
    createCase: 'Новый тест-кейс',
    editCase: 'Редактировать тест-кейс',
    createChecklist: 'Новый чек-лист',
    editChecklist: 'Редактировать чек-лист',
    title: 'Название',
    suite: 'Раздел',
    priority: 'Приоритет',
    status: 'Статус',
    automation: 'Автоматизация',
    tagsLabel: 'Теги',
    tagsHint: 'Через запятую, например: smoke, auth, ios',
    preconditions: 'Предусловия',
    steps: 'Шаги проверки',
    addStep: 'Добавить шаг',
    action: 'Действие',
    expectedResult: 'Ожидаемый результат',
    checklistItems: 'Пункты чек-листа',
    addChecklistItem: 'Добавить пункт',
    section: 'Секция',
    itemTitle: 'Что проверить',
    expectedHint: 'Подсказка / ожидание',
    bulkPaste: 'Массовая вставка строками',
    bulkPastePlaceholder: 'Вставьте пункты с новой строки — каждая строка станет пунктом чек-листа',
    applyBulkPaste: 'Добавить строки',
    // CSV
    csvImportTitle: 'Импорт тест-кейсов и чек-листов',
    csvMode: 'Режим импорта',
    csvModeCreate: 'Создать новые записи',
    csvModeUpsert: 'Обновить существующие по коду теста (напр. WEB-1) и добавить новые',
    csvChooseFile: 'Файл для импорта',
    csvInsertSample: 'Вставить пример CSV',
    csvOrPaste: 'Или вставьте текст CSV:',
    csvPreviewBtn: 'Проверить перед импортом',
    csvImportBtn: 'Импортировать',
    csvPreviewSummary: 'Найдено элементов',
    csvDelimiterLabel: 'Разделитель',
    csvDone: 'Импорт успешно завершён',
    csvCreatedCases: 'Создано кейсов',
    csvCreatedChecklists: 'Создано чек-листов',
    csvUpdatedItems: 'Обновлено',
    csvCreatedSuites: 'Создано разделов',
    // Runs & Runner
    newRun: 'Новый прогон',
    runTitle: 'Название прогона',
    runTitlePlaceholder: 'Например: Релиз 1.2 Smoke',
    environment: 'Окружение',
    environmentPlaceholder: 'Например: iOS 18 / Stage',
    runScopeAll: 'В прогон войдут все активные тесты проекта (нажмите на разделы ниже, чтобы ограничить выборку):',
    runScopeSuites: 'Выбранные разделы (включая вложенные):',
    runsEmptyTitle: 'Прогонов пока нет',
    runsEmptyHint:
      'Прогон фиксирует точную копию выбранных тестов на момент запуска — правки в библиотеке не исказят историю.',
    openRunner: 'Открыть прогон',
    statTotal: 'Всего',
    statPassed: 'Успешно',
    statFailed: 'Провален',
    statBlocked: 'Заблокирован',
    statSkipped: 'Пропущен',
    statUntested: 'Не пройден',
    open: 'Открыт',
    closed: 'Закрыт',
    closeRun: 'Закрыть прогон',
    reopenRun: 'Переоткрыть',
    untested: 'Не пройден',
    passed: 'Успешно',
    failed: 'Провален',
    blocked: 'Заблокирован',
    skipped: 'Пропущен',
    checkPassShort: 'ОК',
    checkFailShort: 'Ошибка',
    checkBlockShort: 'Блок',
    checkSkipShort: 'Пропуск',
    progressCompleted: 'пройдено',
    nextUntested: 'Следующий непройденный →',
    actualResult: 'Фактический результат',
    comment: 'Комментарий',
    saveResult: 'Сохранить результат',
    linkedIssues: 'Связанные задачи / баги',
    addIssue: 'Привязать',
    issueKeyPlaceholder: 'Номер задачи в трекере (напр. YT-42)',
    issueUrlPlaceholder: 'Ссылка URL (необязательно)',
    noIntegrationHint:
      'Чтобы создавать баги в 1 клик, подключите YouTrack или Jira в Настройках.',
    // Settings
    systemInfo: 'Состояние системы',
    dbDialect: 'База данных',
    authMode: 'Режим доступа',
    version: 'Версия',
    usersManagement: 'Пользователи и роли',
    singleUserNote:
      'Сейчас включён локальный режим одного пользователя (single-user). Добавленные здесь аккаунты начнут работать при переключении сервера в режим AUTH_MODE=multi-user.',
    addUser: 'Добавить пользователя',
    role: 'Роль',
    active: 'Активен',
    inactive: 'Отключён',
    auditLog: 'Журнал аудита (последние 50)',
    confirmDeleteTitle: 'Подтвердите удаление',
    confirmDeleteBtn: 'Удалить',
    confirmDeleteProject:
      'Вы уверены, что хотите удалить проект? Все разделы, тест-кейсы, чек-листы и прогоны внутри него будут удалены безвозвратно.',
    confirmDeleteSuite:
      'Удалить этот раздел? Вложенные подразделы и тесты не пропадут, а перенесутся на уровень выше.',
    confirmDeleteItem: 'Переместить этот тест в корзину?',
    confirmPurgeItem: 'Удалить этот тест навсегда? Это действие нельзя отменить.',
    confirmDeleteRun: 'Удалить этот прогон и все его результаты?',
    confirmDeleteIssue: 'Отвязать эту задачу/баг от результата прогона?',
    integrationsTitle: 'Интеграции с YouTrack и Jira',
    integrationProject: 'Проект в Testfed',
    integrationProvider: 'Трекер',
    integrationName: 'Название интеграции',
    integrationNamePlaceholder: 'Например: Company YouTrack',
    integrationUrl: 'URL сервера трекера',
    integrationUrlPlaceholder: 'https://yt.company.local',
    integrationAuthType: 'Способ авторизации',
    integrationCreds: 'Токен доступа (или email:token для Jira Cloud)',
    integrationCredsPlaceholder: 'perm:... или email:api_token',
    integrationDefaultKey: 'Код проекта в YouTrack / Jira',
    integrationDefaultKeyPlaceholder: 'Например: APP (префикс задач APP-123)',
    integrationAdd: 'Подключить трекер',
    integrationTest: 'Проверить',
    confirmDeleteIntegration: 'Удалить эту интеграцию?',
    createBugBtn: 'Создать баг',
    createBugTitle: 'Создать баг в трекере',
    bugTitleLabel: 'Заголовок бага',
    bugDescLabel: 'Описание и шаги воспроизведения',
    syncStatus: 'Обновить статус',
    all: 'Все',
    disableUser: 'Отключить',
    enableUser: 'Включить',
    noProjectsForIntegrations:
      'Сначала создайте проект — интеграции YouTrack и Jira настраиваются для конкретного проекта.',
    goToProjects: 'Перейти к проектам',
    integrationEnabled: 'Вкл',
    integrationDisabled: 'Выкл',
    integrationSaved: 'Интеграция сохранена',
    integrationHintYoutrack: 'YouTrack: выберите Bearer + Permanent Token (perm:...)',
    integrationHintJira: 'Jira Server/DC: Bearer PAT · Jira Cloud: Basic email:api_token',
    attachments: 'Вложения (скриншоты / логи)',
    attachFile: 'Прикрепить файл',
    uploading: 'Загрузка...',
    confirmDeleteAttachment: 'Удалить этот прикреплённый файл?',
    attachmentHint: 'PNG, JPEG, WebP, GIF, TXT, JSON, CSV, PDF, ZIP',
    exportJson: 'JSON',
    exportMd: 'MD',
    importTabCsv: 'CSV',
    importTabJson: 'JSON',
    jsonOrPaste: 'Или вставьте JSON (формат testfed-json)',
    htmlReport: 'HTML / PDF отчёт',
    exportXlsx: 'XLSX',
    importTabXlsx: 'XLSX',
    xlsxFileHint: 'Поддерживается стандартная таблица Testfed (.xlsx), формат колонок совпадает с CSV.',
    xlsxSelectedFile: 'Выбран файл',
    tabEditor: 'Редактор',
    tabHistory: 'История версий',
    revisionHistoryEmpty: 'История изменений пока пуста.',
    revisionCreated: 'Создан',
    revisionUpdated: 'Изменён',
    revisionRestored: 'Откат',
    revisionImported: 'Импорт',
    revisionCurrentBadge: 'Текущая',
    revisionRestoreBtn: 'Откатить',
    revisionRestoreConfirmTitle: 'Откатить к версии?',
    revisionRestoreConfirmMsg: 'Текущие поля, шаги/пункты и теги будут заменены состоянием выбранной ревизии (в истории появится новая версия).',
    revisionChanges: 'Изменения',
    revisionNoChanges: 'Без изменений по сравнению с предыдущей версией',
    revisionStepsCount: 'Шагов',
    revisionChecklistCount: 'Пунктов',
    ssoDivider: 'или войти через',
    ssoSignInWith: 'Войти через',
    authTabLocal: 'Локальный вход',
    authTabLdap: 'LDAP',
    ldapUsername: 'Логин / Email (LDAP)',
    ssoErrorDisabled: 'Учётная запись отключена администратором.',
    ssoErrorFailed: 'Не удалось выполнить вход через SSO.',
    itemTitlePlaceholder: 'Например: Успешный вход по email и паролю',
    itemDescPlaceholder: 'Цель проверки или краткий контекст (необязательно)',
    preconditionsPlaceholder: 'Что должно быть готово до начала теста (например: пользователь авторизован)',
    actualResultPlaceholder: 'Что произошло на самом деле (особенно важно при провале теста)',
    commentPlaceholder: 'Заметка тестировщика, ссылка на лог или окружение',
    retry: 'Повторить',
    errNetworkOffline:
      'Нет связи с сервером Testfed. Убедитесь, что сервер запущен (pnpm start) и доступен.',
    errProjectKeyFormat:
      'Код проекта должен состоять из одного слова латиницей без пробелов (2–16 символов: буквы A–Z, цифры, "_" или "-"). Например: SHIEKH_WEB или WEB.',
    errValidationPrefix: 'Проверьте правильность заполнения полей',
    errUnauthorized: 'Требуется авторизация. Пожалуйста, войдите в систему.',
    errForbidden: 'Недостаточно прав для выполнения этого действия.',
    errNotFound: 'Запрошенный объект не найден.',
    errConflict: 'Запись с такими данными уже существует.',
    errTooLarge: 'Размер передаваемых данных превышает допустимый лимит.',
    errTooManyRequests: 'Слишком много попыток. Повторите позже',
    errTrackerGateway: 'Ошибка при обращении к трекеру',
    retestFromTracker: 'Взять на ре-тест из трекера',
    retestModalTitle: 'Импорт задач на ре-тест (YouTrack / Jira)',
    retestSearchQuery: 'Запрос поиска (YouTrack query или Jira JQL)',
    retestSearchBtn: 'Найти задачи',
    retestSelectedCount: 'Выбрано задач',
    retestCreateRunBtn: 'Создать прогон ре-теста',
    retestNoResults: 'По этому запросу задачи не найдены.',
    retestNoIntegrationsHint:
      'Чтобы брать баги на ре-тест, подключите YouTrack или Jira в Настройках.',
    pushStatusBtn: 'Статус в трекере',
    pushStatusTitle: 'Обновить статус в трекере',
    pushStatusTarget: 'Новый статус (например: Verified, Fixed, Closed)',
    pushStatusIncludeNotes: 'Добавить фактический результат и комментарий в тикет',
    pushStatusSubmit: 'Обновить в трекере',
    pushStatusSuccess: 'Статус обновлён в трекере',
    editProject: 'Редактировать проект',
    cloneProject: 'Клонировать проект',
    projectAccess: 'Доступ наблюдателей (Viewer)',
    projectAccessTitle: 'Доступ наблюдателей к проекту',
    projectAccessHint:
      'Выберите пользователей с ролью «Наблюдатель», которым будет открыт этот проект (только чтение и локальная песочница выполнения).',
    projectAccessNoViewers: 'В системе пока нет активных пользователей с ролью «Наблюдатель».',
    viewerNoProjectsTitle: 'Нет назначенных проектов',
    viewerNoProjectsHint:
      'Попросите администратора или QA-лида выдать вам доступ к нужным проектам.',
    viewerSandboxBanner:
      'Режим наблюдателя (только чтение): вы можете отмечать шаги и пункты локально для проверки, но изменения не сохраняются в TMS.',
    viewerSandboxReset: 'Сбросить отметки',
  },
  en: {
    brand: 'Testfed',
    projects: 'Projects',
    settings: 'Settings',
    logout: 'Sign out',
    loading: 'Loading...',
    save: 'Save',
    savedFeedback: 'Saved ✓',
    cancel: 'Cancel',
    create: 'Create',
    edit: 'Edit',
    copy: 'Copy',
    delete: 'Delete',
    restore: 'Restore',
    purge: 'Delete forever',
    close: 'Close',
    search: 'Search by code or title...',
    setupTitle: 'Initial Admin Setup',
    setupSubtitle: 'Create the first administrator account for multi-user mode.',
    loginTitle: 'Sign in to Testfed',
    email: 'Email',
    password: 'Password',
    displayName: 'Display Name',
    signIn: 'Sign in',
    createAdmin: 'Create Admin',
    newProject: 'New Project',
    projectKey: 'Project Code (test prefix)',
    projectKeyPlaceholder: 'e.g. WEB, IOS, API',
    projectKeyHint: '2–12 Latin letters/digits. Used to number tests: WEB-1, WEB-2…',
    projectName: 'Project Name',
    projectNamePlaceholder: 'e.g. Storefront Web App',
    projectDesc: 'Description (optional)',
    projectDescPlaceholder: 'Briefly describe what is tested in this project',
    repository: 'Repository',
    testRuns: 'Test Runs',
    casesCount: 'Cases',
    checklistsCount: 'Checklists',
    activeRuns: 'Active Runs',
    onboardingTitle: 'Welcome to Testfed',
    onboardingSubtitle:
      'Create your first project to organize test cases, checklists, and test runs.',
    onboardingStep1: '1. Create a project with a short code for numbering tests (e.g. WEB).',
    onboardingStep2: '2. Add test cases, checklists, or import a file (CSV, JSON, or Excel XLSX).',
    onboardingStep3: '3. Start a test run and record results on desktop or mobile.',
    createFirstProject: 'Create first project',
    suites: 'Suites',
    allItems: 'All Items',
    rootItems: 'Root (no suite)',
    trash: 'Trash',
    trashBannerTitle: 'Trash view: showing deleted items',
    trashBannerHint: 'You can restore an item back to the repository or purge it permanently.',
    backToActive: 'Back to active items',
    newSuite: 'New Suite',
    newSuiteLabel: 'Suite name',
    newSuiteDesc: 'Suites help group tests by feature or module (e.g. Authentication).',
    newCase: '+ Test Case',
    newChecklist: '+ Checklist',
    importCsv: 'Import',
    exportLabel: 'Export:',
    exportCsv: 'CSV',
    startRun: 'Start Run',
    startRunLabel: 'Test Run title',
    startRunDesc: 'Active items from the selected suite (or entire project) will be snapshotted.',
    allKinds: 'All types',
    kindCase: 'Test Case',
    kindChecklist: 'Checklist',
    allPriorities: 'All priorities',
    allTags: 'All tags',
    stepsCount: 'steps',
    itemsCount: 'items',
    emptyRepoFiltered: 'No items match the selected filters.',
    emptyRepoTitle: 'Your repository is empty',
    emptyRepoHint:
      'Use a Test Case for step-by-step scenarios, or a Checklist for quick item-by-item verification.',
    copySuite: 'Copy subtree',
    renameSuite: 'Rename suite',
    createCase: 'New Test Case',
    editCase: 'Edit Test Case',
    createChecklist: 'New Checklist',
    editChecklist: 'Edit Checklist',
    title: 'Title',
    suite: 'Suite',
    priority: 'Priority',
    status: 'Status',
    automation: 'Automation',
    tagsLabel: 'Tags',
    tagsHint: 'Comma separated, e.g. smoke, auth, ios',
    preconditions: 'Preconditions',
    steps: 'Test Steps',
    addStep: 'Add step',
    action: 'Action',
    expectedResult: 'Expected result',
    checklistItems: 'Checklist Items',
    addChecklistItem: 'Add item',
    section: 'Section',
    itemTitle: 'Check item',
    expectedHint: 'Expected hint',
    bulkPaste: 'Bulk paste lines',
    bulkPastePlaceholder: 'Paste lines here — each line becomes a checklist item',
    applyBulkPaste: 'Add lines',
    csvImportTitle: 'Import Test Cases & Checklists',
    csvMode: 'Import mode',
    csvModeCreate: 'Create new items',
    csvModeUpsert: 'Update existing by test code (e.g. WEB-1) and add new',
    csvChooseFile: 'File to import',
    csvInsertSample: 'Insert sample CSV',
    csvOrPaste: 'Or paste CSV text:',
    csvPreviewBtn: 'Validate & preview',
    csvImportBtn: 'Import',
    csvPreviewSummary: 'Detected items',
    csvDelimiterLabel: 'Delimiter',
    csvDone: 'Import complete',
    csvCreatedCases: 'Created cases',
    csvCreatedChecklists: 'Created checklists',
    csvUpdatedItems: 'Updated',
    csvCreatedSuites: 'Created suites',
    newRun: 'New Test Run',
    runTitle: 'Run Title',
    runTitlePlaceholder: 'e.g. Release 1.2 Smoke',
    environment: 'Environment',
    environmentPlaceholder: 'e.g. iOS 18 / Stage',
    runScopeAll: 'All active tests in the project will be included (click suites below to narrow scope):',
    runScopeSuites: 'Selected suites (including nested sub-suites):',
    runsEmptyTitle: 'No test runs yet',
    runsEmptyHint:
      'A test run freezes a snapshot of selected tests so future edits never alter past run history.',
    openRunner: 'Open Runner',
    statTotal: 'Total',
    statPassed: 'Passed',
    statFailed: 'Failed',
    statBlocked: 'Blocked',
    statSkipped: 'Skipped',
    statUntested: 'Untested',
    open: 'Open',
    closed: 'Closed',
    closeRun: 'Close Run',
    reopenRun: 'Reopen',
    untested: 'Untested',
    passed: 'Passed',
    failed: 'Failed',
    blocked: 'Blocked',
    skipped: 'Skipped',
    checkPassShort: 'Pass',
    checkFailShort: 'Fail',
    checkBlockShort: 'Block',
    checkSkipShort: 'Skip',
    progressCompleted: 'completed',
    nextUntested: 'Next untested →',
    actualResult: 'Actual result',
    comment: 'Comment',
    saveResult: 'Save result',
    linkedIssues: 'Linked Issues / Bugs',
    addIssue: 'Link',
    issueKeyPlaceholder: 'Tracker issue ID (e.g. YT-42)',
    issueUrlPlaceholder: 'URL (optional)',
    noIntegrationHint:
      'Connect YouTrack or Jira in Settings to create bugs in 1 click.',
    systemInfo: 'System Status',
    dbDialect: 'Database',
    authMode: 'Auth Mode',
    version: 'Version',
    usersManagement: 'Users & Roles',
    singleUserNote:
      'Currently running in local single-user mode. Accounts created here take effect when switching to AUTH_MODE=multi-user.',
    addUser: 'Add User',
    role: 'Role',
    active: 'Active',
    inactive: 'Inactive',
    auditLog: 'Audit Log (latest 50)',
    confirmDeleteTitle: 'Confirm Deletion',
    confirmDeleteBtn: 'Delete',
    confirmDeleteProject:
      'Are you sure you want to delete this project? All suites, test cases, checklists, and test runs inside it will be permanently deleted.',
    confirmDeleteSuite:
      'Delete this suite? Nested sub-suites and test items will be moved up to the parent level.',
    confirmDeleteItem: 'Move this test item to Trash?',
    confirmPurgeItem: 'Permanently delete this test item? This cannot be undone.',
    confirmDeleteRun: 'Delete this test run and all of its execution results?',
    confirmDeleteIssue: 'Unlink this issue from the run item?',
    integrationsTitle: 'YouTrack & Jira Integrations',
    integrationProject: 'Testfed Project',
    integrationProvider: 'Tracker',
    integrationName: 'Integration name',
    integrationNamePlaceholder: 'e.g. Company YouTrack',
    integrationUrl: 'Tracker Base URL',
    integrationUrlPlaceholder: 'https://yt.company.local',
    integrationAuthType: 'Auth Type',
    integrationCreds: 'Access token (or email:token for Jira Cloud)',
    integrationCredsPlaceholder: 'perm:... or email:api_token',
    integrationDefaultKey: 'Project code in YouTrack / Jira',
    integrationDefaultKeyPlaceholder: 'e.g. APP (prefix for APP-123)',
    integrationAdd: 'Connect Tracker',
    integrationTest: 'Test',
    confirmDeleteIntegration: 'Delete this integration?',
    createBugBtn: 'Create Bug',
    createBugTitle: 'Create Bug in Tracker',
    bugTitleLabel: 'Bug Summary',
    bugDescLabel: 'Description & Reproduction Steps',
    syncStatus: 'Sync status',
    all: 'All',
    disableUser: 'Disable',
    enableUser: 'Enable',
    noProjectsForIntegrations:
      'Create a project first — YouTrack and Jira integrations are configured per project.',
    goToProjects: 'Go to Projects',
    integrationEnabled: 'Enabled',
    integrationDisabled: 'Disabled',
    integrationSaved: 'Integration saved',
    integrationHintYoutrack: 'YouTrack: use Bearer + Permanent Token (perm:...)',
    integrationHintJira: 'Jira Server/DC: Bearer PAT · Jira Cloud: Basic email:api_token',
    attachments: 'Attachments (screenshots / logs)',
    attachFile: 'Attach file',
    uploading: 'Uploading...',
    confirmDeleteAttachment: 'Delete this attached file?',
    attachmentHint: 'PNG, JPEG, WebP, GIF, TXT, JSON, CSV, PDF, ZIP',
    exportJson: 'JSON',
    exportMd: 'MD',
    importTabCsv: 'CSV',
    importTabJson: 'JSON',
    jsonOrPaste: 'Or paste JSON (testfed-json format)',
    htmlReport: 'HTML / PDF Report',
    exportXlsx: 'XLSX',
    importTabXlsx: 'XLSX',
    xlsxFileHint: 'Supports standard Testfed workbook (.xlsx) with the same columns as CSV.',
    xlsxSelectedFile: 'Selected file',
    tabEditor: 'Editor',
    tabHistory: 'Revision History',
    revisionHistoryEmpty: 'No revisions recorded yet.',
    revisionCreated: 'Created',
    revisionUpdated: 'Updated',
    revisionRestored: 'Restored',
    revisionImported: 'Imported',
    revisionCurrentBadge: 'Current',
    revisionRestoreBtn: 'Restore',
    revisionRestoreConfirmTitle: 'Restore revision?',
    revisionRestoreConfirmMsg: 'Current fields, steps/checklist items, and tags will be replaced with this revision (a new version entry will be recorded).',
    revisionChanges: 'Changes',
    revisionNoChanges: 'No field differences from previous version',
    revisionStepsCount: 'Steps',
    revisionChecklistCount: 'Items',
    ssoDivider: 'or continue with',
    ssoSignInWith: 'Sign in with',
    authTabLocal: 'Local',
    authTabLdap: 'LDAP',
    ldapUsername: 'Username / Email (LDAP)',
    ssoErrorDisabled: 'Account is disabled by administrator.',
    ssoErrorFailed: 'SSO authentication failed.',
    itemTitlePlaceholder: 'e.g. Successful login with email and password',
    itemDescPlaceholder: 'Test objective or brief context (optional)',
    preconditionsPlaceholder: 'What must be ready before the test starts (e.g. user is logged in)',
    actualResultPlaceholder: 'What actually happened (especially important when a test fails)',
    commentPlaceholder: 'Tester note, log link, or environment details',
    retry: 'Retry',
    errNetworkOffline:
      'Cannot reach Testfed server. Make sure the server is running (pnpm start) and accessible.',
    errProjectKeyFormat:
      'Project code must be a single Latin word without spaces (2–16 chars: A–Z, digits, "_" or "-"). Example: SHIEKH_WEB or WEB.',
    errValidationPrefix: 'Please check the form fields',
    errUnauthorized: 'Authentication required. Please sign in.',
    errForbidden: 'You do not have permission for this action.',
    errNotFound: 'Requested resource was not found.',
    errConflict: 'A record with these values already exists.',
    errTooLarge: 'Uploaded payload exceeds the maximum allowed size.',
    errTooManyRequests: 'Too many attempts. Please try again later',
    errTrackerGateway: 'Tracker communication error',
    retestFromTracker: 'Re-test from Tracker',
    retestModalTitle: 'Import Issues for Re-test (YouTrack / Jira)',
    retestSearchQuery: 'Search query (YouTrack query or Jira JQL)',
    retestSearchBtn: 'Search Issues',
    retestSelectedCount: 'Selected issues',
    retestCreateRunBtn: 'Create Re-test Run',
    retestNoResults: 'No issues matched this query.',
    retestNoIntegrationsHint:
      'Connect YouTrack or Jira in Settings to import bugs for re-test.',
    pushStatusBtn: 'Tracker Status',
    pushStatusTitle: 'Update Status in Tracker',
    pushStatusTarget: 'Target status (e.g. Verified, Fixed, Closed)',
    pushStatusIncludeNotes: 'Post actual result and comment to the ticket',
    pushStatusSubmit: 'Update in Tracker',
    pushStatusSuccess: 'Status updated in tracker',
    editProject: 'Edit project',
    cloneProject: 'Clone project',
    projectAccess: 'Viewer access',
    projectAccessTitle: 'Viewer Access to Project',
    projectAccessHint:
      'Select Viewer users who can open this project (read-only + local execution sandbox).',
    projectAccessNoViewers: 'No active Viewer users found in the system yet.',
    viewerNoProjectsTitle: 'No assigned projects',
    viewerNoProjectsHint:
      'Ask an Admin or QA Lead to grant you access to the required projects.',
    viewerSandboxBanner:
      'Viewer mode (read-only): you can click through test statuses and checklists locally, but changes are never saved to TMS.',
    viewerSandboxReset: 'Reset local marks',
  },
} as const;

export type TranslationKey = keyof (typeof DICT)['ru'];

const PRIORITY_LABELS: Record<Lang, Record<Priority, string>> = {
  ru: {
    critical: 'Критический',
    high: 'Высокий',
    medium: 'Средний',
    low: 'Низкий',
  },
  en: {
    critical: 'Critical',
    high: 'High',
    medium: 'Medium',
    low: 'Low',
  },
};

const ITEM_STATUS_LABELS: Record<Lang, Record<TestItemStatus, string>> = {
  ru: {
    active: 'Активен',
    draft: 'Черновик',
    deprecated: 'Устарел',
  },
  en: {
    active: 'Active',
    draft: 'Draft',
    deprecated: 'Deprecated',
  },
};

const AUTOMATION_LABELS: Record<Lang, Record<AutomationStatus, string>> = {
  ru: {
    manual: 'Ручной',
    automated: 'Автотест',
  },
  en: {
    manual: 'Manual',
    automated: 'Automated',
  },
};

const ROLE_LABELS: Record<Lang, Record<UserRole, string>> = {
  ru: {
    admin: 'Администратор',
    lead: 'QA-лид',
    tester: 'Тестировщик',
    viewer: 'Наблюдатель',
  },
  en: {
    admin: 'Admin',
    lead: 'QA Lead',
    tester: 'Tester',
    viewer: 'Viewer',
  },
};

export function formatPriority(lang: Lang, p: Priority): string {
  return PRIORITY_LABELS[lang][p];
}

export function formatItemStatus(lang: Lang, s: TestItemStatus): string {
  return ITEM_STATUS_LABELS[lang][s];
}

export function formatAutomation(lang: Lang, a: AutomationStatus): string {
  return AUTOMATION_LABELS[lang][a];
}

export function formatRole(lang: Lang, r: UserRole): string {
  return ROLE_LABELS[lang][r];
}

interface I18nContextValue {
  lang: Lang;
  toggleLang: () => void;
  t: (key: TranslationKey) => string;
  tPriority: (p: Priority) => string;
  tItemStatus: (s: TestItemStatus) => string;
  tAutomation: (a: AutomationStatus) => string;
  tRole: (r: UserRole) => string;
  formatError: (err: unknown) => string;
}

const I18nContext = createContext<I18nContextValue | null>(null);

export function I18nProvider({ children }: { children: React.ReactNode }) {
  const [lang, setLang] = useState<Lang>(() => {
    const saved = localStorage.getItem('testfed_lang');
    return saved === 'en' ? 'en' : 'ru';
  });

  const toggleLang = () => {
    setLang((prev) => {
      const next: Lang = prev === 'ru' ? 'en' : 'ru';
      localStorage.setItem('testfed_lang', next);
      return next;
    });
  };

  const t = (key: TranslationKey): string => DICT[lang][key];

  const formatError = (err: unknown): string => {
    if (err instanceof ApiError) {
      if (err.status === 0 || err.message === 'NETWORK_ERROR') {
        return t('errNetworkOffline');
      }
      if (err.fieldErrors?.key?.length) {
        return t('errProjectKeyFormat');
      }
      if (err.status === 401) {
        return `${t('errUnauthorized')} (${err.message})`;
      }
      if (err.status === 403) {
        return `${t('errForbidden')} (${err.message})`;
      }
      if (err.status === 413) {
        return t('errTooLarge');
      }
      if (err.status === 429) {
        return `${t('errTooManyRequests')} (${err.message})`;
      }
      if (err.status === 502) {
        return `${t('errTrackerGateway')}: ${err.message}`;
      }
      if (err.status === 400 && err.message.startsWith('Validation error')) {
        return `${t('errValidationPrefix')}: ${err.message.replace(/^Validation error\s*/, '')}`;
      }
      return err.message;
    }
    if (err instanceof TypeError && /fetch|network|load failed/i.test(err.message)) {
      return t('errNetworkOffline');
    }
    return err instanceof Error ? err.message : 'Unexpected error';
  };

  return (
    <I18nContext.Provider
      value={{
        lang,
        toggleLang,
        t,
        tPriority: (p) => formatPriority(lang, p),
        tItemStatus: (s) => formatItemStatus(lang, s),
        tAutomation: (a) => formatAutomation(lang, a),
        tRole: (r) => formatRole(lang, r),
        formatError,
      }}
    >
      {children}
    </I18nContext.Provider>
  );
}

export function useI18n(): I18nContextValue {
  const ctx = useContext(I18nContext);
  if (!ctx) throw new Error('useI18n must be used inside I18nProvider');
  return ctx;
}
