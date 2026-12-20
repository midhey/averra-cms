---
title: Переезд с отдельного приложения
description: "Перенос прогресса EnglishBook и настройка постоянных перенаправлений со старого домена."
sidebar:
  order: 8
---

## До переключения домена

1. [Включите кабинет](/averra-cms/learn/cabinet/#на-сервере) и
   [импортируйте курсы EnglishBook](/averra-cms/learn/import/). Проверьте, что открываются курс,
   урок и тест уровня на новом домене.
2. Включите перенос прогресса: в **Обучение → Настройки кабинета → Перенос прогресса** выберите
   формат **EnglishBook**, основной курс и курс IT, затем нажмите **Сохранить**
   ([подробнее](/averra-cms/admin/courses/#перенос-прогресса)). Через API это настройка
   `progressImport` с форматом `englishbook` и курсами сайта
   (см. [API настроек кабинета](/averra-cms/dev/api/)):

   ```json
   { "progressImport": { "format": "englishbook", "courses": { "main": "english", "it": "english-it" } } }
   ```

   На установках, где курсы `english` и `english-it` уже были до версии с этой настройкой,
   обновление включает перенос само.
3. Сообщите ученикам дату переключения, пока старое приложение открывается. Для экспорта нужен
   тот же браузер, в котором ученик занимался на `english.midhey.ru`.
4. В старом приложении откройте **Конфиденциальность** (`/privacy`). В разделе **Мой прогресс**
   нажмите **Сохранить в файл**. После перенаправления новый домен не сможет прочитать старое
   хранилище браузера.

## Как ученику восстановить прогресс

1. Откройте новый кабинет и до входа перейдите в **Прогресс → Резервная копия**. Через
   **Выбрать JSON** откройте файл `englishbook-progress-….json`.
2. Нажмите **Заменить текущий прогресс**. Если уже занимались гостем на новом домене, сначала
   скачайте копию оттуда. Импорт заменяет текущий гостевой прогресс этого браузера.
3. Проверьте оглавление и словарь, затем войдите по коду из письма. Если в аккаунте есть данные,
   подтвердите объединение в предложении кабинета. Опыт и активность из файла не прибавляются
   к уже перенесённым: файл, объединённый на втором устройстве, их не удваивает.

Поддерживается формат EnglishBook `version: 1`. Уроки привязываются по стабильным ключам к
курсам из настройки `progressImport`: основной курс — к `main`, треки IT (ключи уроков с `it-`) — к
`it`. Переносятся баллы уроков, результат теста с оценками навыков,
сертификаты уровней, карточки словаря со сроками повторения, опыт, серия, цель и достижения.
Количество ответов в старом результате неизвестно, поэтому кабинет выводит только уровень и
навыки. История показов предложений, тема интерфейса и ошибки по темам остаются в старом формате.

## Постоянное перенаправление

После срока для экспорта настройте 301 на сервере, который обслуживает `english.midhey.ru`.
DNS старого домена должен вести на сервер перенаправления, а на сервере нужен действующий
сертификат старого домена. Пример для Caddy. Замените `learn.example.ru` на домен нового кабинета.

```caddyfile
english.midhey.ru {
  @itLesson path_regexp itLesson ^/lesson/(it-[a-z0-9-]+)/?$
  @lesson path_regexp lesson ^/lesson/([a-z0-9-]+)/?$

  route {
    redir /course https://learn.example.ru/courses/english permanent
    redir /it https://learn.example.ru/courses/english-it permanent
    redir /test/result https://learn.example.ru/courses/english/test/result permanent
    redir /test https://learn.example.ru/courses/english/test permanent
    redir /progress https://learn.example.ru/progress permanent
    redir /vocab https://learn.example.ru/vocab permanent
    redir @itLesson https://learn.example.ru/courses/english-it/lessons/{re.itLesson.1} permanent
    redir @lesson https://learn.example.ru/courses/english/lessons/{re.lesson.1} permanent
    redir https://learn.example.ru/ permanent
  }
}
```

Для Caddy с системной службой проверьте конфигурацию и перезагрузите её.

```sh
sudo caddy validate --config /etc/caddy/Caddyfile
sudo systemctl reload caddy
curl -I https://english.midhey.ru/test
```

Ответ должен содержать `301` и `Location` с адресом нового теста. Если старое приложение ещё
открывается из кеша, проверьте переход в приватном окне. Экспорт уже сохранённого прогресса
делайте в исходном браузере до переключения.
