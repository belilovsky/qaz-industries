#!/usr/bin/env python3
"""Build and verify the local RU/KK/EN interface translation catalog.

The public site never calls a third-party translation service.  ``--write`` is
an operator-only refresh command; the generated catalog is shipped as a
same-origin release asset and ``--check`` verifies that source strings have not
outgrown it.
"""

from __future__ import annotations

import argparse
import ast
from concurrent.futures import ThreadPoolExecutor, as_completed
import hashlib
import json
from html.parser import HTMLParser
from pathlib import Path
import re
import time
from typing import Iterable
from urllib.parse import urlencode
from urllib.request import Request, urlopen


ROOT = Path(__file__).resolve().parents[1]
CATALOG = ROOT / "data" / "ui-locale.v1.json"
SPLIT = "__QAZ_I18N_SPLIT__"
CYRILLIC = re.compile(r"[А-Яа-яЁёӘәҒғҚқҢңӨөҰұҮүҺһІі]")
JS_STRING = re.compile(r"(['\"`])((?:\\.|(?!\1).)*?)\1", re.DOTALL)
TEMPLATE_EXPR = re.compile(r"\$\{[^{}]*\}")
AVDS_BADGE_LABEL = re.compile(
    r"^Общее покрытие AVDS (?P<version>4\.\d+\.\d+): (?P<coverage>\d+) процентов; "
    r"базовый маршрутный контракт: (?P<routes>\d+) процент(?:а|ов)?$"
)
TARGETS = {"kk-KZ": "kk", "en-US": "en"}
MANUAL_OVERRIDES = {
    "kk-KZ": {
        "Пробел": "Бос орын",
        "Выпуски": "Шығарылымдар",
        "Значение": "Мәні",
        "Реестр": "Тізілім",
        "Обзор": "Шолу",
        "Выгрузка": "Экспорт",
        "экспорт": "экспорт",
        "методика и экспорт": "әдістеме және экспорт",
        "Слои отраслевого профиля": "Салалық профиль қабаттары",
        "Сравнение международных отраслевых продуктов": "Халықаралық салалық өнімдерді салыстыру",
        "Что брать у каждого": "Әрқайсысынан не алу керек",
        "Трекеры GEM объединяют базу активов, карту, панель, сводные таблицы, методику и экспорт данных.": "GEM трекерлері активтер базасын, картаны, бақылау тақтасын, жиынтық кестелерді, әдістеме мен деректерді жүктеп алу мүмкіндігін біріктіреді.",
        "Международные примеры и структура отраслевого профиля с проверяемыми данными.": "Халықаралық мысалдар және тексерілетін деректері бар салалық профильдің құрылымы.",
        "7 международных примеров": "7 халықаралық мысал",
        "Открыть источник ↗": "Дереккөзді ашу ↗",
        "Что входит в": "Салалық профильге не",
        "отраслевой профиль?": "кіреді?",
        "В обзоре сопоставлены структура и возможности международных продуктов: профиль отрасли, сравнение, география, цепочки стоимости, занятость, стратегия, методика и экспорт данных.": "Шолуда халықаралық өнімдердің құрылымы мен мүмкіндіктері салыстырылады: салалық профиль, салыстыру, география, құн тізбектері, жұмыспен қамту, стратегия, әдістеме және деректер экспорты.",
        "01 / ПРИМЕРЫ": "01 / МЫСАЛДАР",
        "Чему учит каждый пример": "Әр мысалдан не үйренуге болады",
        "фокус страны и сравнение": "Ел фокусы және салыстыру",
        "цепочки стоимости": "құн тізбектері",
        "анализ начинается с вопроса": "Сұрақтан басталатын талдау",
        "Решение для QAZ.INDUSTRIES": "QAZ.INDUSTRIES үшін дизайн бағыты",
        "решение для QAZ.INDUSTRIES": "QAZ.INDUSTRIES үшін дизайн бағыты",
        "Профиль объединяет показатели с годом, данные о занятости и зарплатах, профессии, межотраслевые потоки и прогноз занятости.": "Профильде жылы көрсетілген көрсеткіштер, жұмыспен қамту және жалақы деректері, кәсіптер, салааралық ағындар мен жұмыспен қамту болжамы қамтылған.",
        "показатели с годом": "Жылы көрсетілген көрсеткіштер",
        "профессии и зарплаты": "Кәсіптер мен жалақы",
        "межотраслевые потоки": "Салааралық ағындар",
        "В карточке показателя указаны последнее значение и дата, динамика, сравнение с другими странами и ссылки на метаданные.": "Көрсеткіш карточкасында соңғы мәні мен күні, динамикасы, басқа елдермен салыстыруы және метадеректерге сілтемелер беріледі.",
        "динамика и сравнение": "Динамика және салыстыру",
        "Профиль страны связывает торговую структуру, продукты, рынки, сложность экономики и возможные направления роста.": "Атлас елдің сауда құрылымын, өнімдері мен нарықтарын экономикалық күрделілігі және ықтимал өсу бағыттарымен байланыстырады.",
        "02 / МАТРИЦА": "02 / МАТРИЦА",
        "Какие слои есть у международных продуктов": "Халықаралық өнімдерде қандай қабаттар бар",
        "План охватывает девять подсекторов и рассматривает вклад в экономику, занятость, выбросы, энергопотребление и пути декарбонизации.": "Жоспар тоғыз кіші секторды қамтып, олардың экономикаға қосқан үлесін, жұмыспен қамтуды, шығарындыларды, энергия тұтынуды және декарбонизация жолдарын қарастырады.",
        "пути декарбонизации": "Декарбонизация жолдары",
        "Восемь слоёв отраслевого профиля.": "Салалық профильдің сегіз қабаты.",
        "Главная страница остаётся отправной точкой. Профили отраслей раскрывают детали по единой структуре для энергетики, космоса, АПК, водного сектора и следующих направлений.": "Басты бет бастапқы нүкте болып қалады. Салалық профильдер энергетика, ғарыш, АӨК, су саласы мен келесі бағыттарды бірдей құрылыммен көрсетеді.",
        "Открыть отраслевые профили ↗": "Салалық профильдерді ашу ↗",
        "Описание отрасли": "Сала туралы қысқаша мәлімет",
        "Что это за отрасль и почему она важна сейчас.": "Бұл қандай сала және ол қазір неге маңызды.",
        "Методика, дата, реестр источников и экспорт данных.": "Әдістеме, күні, дереккөздер тізілімі және деректер экспорты.",
        "исследование · сентябрь 2026": "Зерттеу · 2026 жылғы қыркүйек",
        "Отчёт MTI описывает разработку и внедрение Industry Transformation Maps в 23 ключевых секторах, охватывавших около 80% экономики.": "MTI есебінде сол кезде экономикасының шамамен 80%-ын қамтыған 23 негізгі сектордағы Industry Transformation Maps карталарының әзірленуі мен іске асырылуы баяндалады.",
        "23 ключевых сектора": "23 негізгі сектор",
        "около 80% экономики": "экономиканың шамамен 80%-ы",
        "Выраженный продуктовый слой": "Өнімнің айқын көрінетін қабаты",
        "Вспомогательный или отсутствующий слой": "Қосалқы немесе жоқ қабат",
        "● — выраженный продуктовый слой; ○ — вспомогательный или отсутствующий слой. Матрица оценивает публичный интерфейс и документацию, а не полноту внутренних данных.": "● — айқын өнім қабаты; ○ — қосалқы немесе жоқ қабат. Матрица ішкі деректердің толықтығын емес, жалпыға ортақ интерфейс пен құжаттаманы бағалайды.",
        "Срез": "Деректер кесіндісі",
        "Практика": "Практика",
        "Тема": "Тақырып",
        "Показано": "Көрсетілді",
        "процент": "пайыз",
        "процента": "пайыз",
        "процентов": "пайыз",
        "; базовый маршрутный контракт:": "; негізгі маршруттық келісімшарт:",
        "Выпуск qz-energy-newsroom-4100f6a1-20260826 · данные на 6 августа": "qz-energy-newsroom-4100f6a1-20260826 шығарылымы · 6 тамыздағы деректер",
        "Контракт принятия QazStack": "QazStack қабылдау келісімшарты",
        "Манифест Platform": "Platform манифесі",
        "Продуктовый контракт QazStack": "QazStack өнімдік келісімшарты",
        "25 августа 2026": "2026 жылғы 25 тамыз",
        "Выпуск 2026-08-21.1 · данные на 24 августа": "2026-08-21.1 шығарылымы · 24 тамыздағы деректер",
        "Выпуск 2026-08-25.2 · данные на 25 августа": "2026-08-25.2 шығарылымы · 25 тамыздағы деректер",
        "Выпуск qazgeo-20260825T102556931z · данные на 25 августа": "qazgeo-20260825T102556931z шығарылымы · 25 тамыздағы деректер",
        "выпуск 2026-08-25.2": "2026-08-25.2 шығарылымы",
        "проверенных фактов": "тексерілген факт",
        "фактов": "факт",
    },
    "en-US": {
        "Пробел": "Gap",
        "Выпуски": "Releases",
        "Значение": "Value",
        "Реестр": "Registry",
        "Обзор": "Overview",
        "Выгрузка": "Export",
        "экспорт": "export",
        "методика и экспорт": "methodology and export",
        "карта и панель": "map and dashboard",
        "Слои отраслевого профиля": "Industry profile layers",
        "Сравнение международных отраслевых продуктов": "Comparison of international industry products",
        "Что брать у каждого": "What to take from each",
        "Трекеры GEM объединяют базу активов, карту, панель, сводные таблицы, методику и экспорт данных.": "GEM trackers combine an asset database, map, dashboard, summary tables, methodology and data downloads.",
        "Международные примеры и структура отраслевого профиля с проверяемыми данными.": "International references and the structure of an industry profile with verifiable data.",
        "7 международных примеров": "7 international references",
        "Открыть источник ↗": "View source ↗",
        "Что входит в": "What is in an",
        "отраслевой профиль?": "industry profile?",
        "В обзоре сопоставлены структура и возможности международных продуктов: профиль отрасли, сравнение, география, цепочки стоимости, занятость, стратегия, методика и экспорт данных.": "The review compares the structure and capabilities of international products: industry profiles, comparisons, geography, value chains, employment, strategy, methodology and data export.",
        "01 / ПРИМЕРЫ": "01 / EXAMPLES",
        "Чему учит каждый пример": "What each reference teaches",
        "фокус страны и сравнение": "Country focus and comparison",
        "цепочки стоимости": "value chains",
        "анализ начинается с вопроса": "Question-led analysis",
        "Решение для QAZ.INDUSTRIES": "Design direction for QAZ.INDUSTRIES",
        "решение для QAZ.INDUSTRIES": "Design direction for QAZ.INDUSTRIES",
        "Профиль объединяет показатели с годом, данные о занятости и зарплатах, профессии, межотраслевые потоки и прогноз занятости.": "The profile brings together year-labelled indicators, employment and wage data, occupations, flows between industries and employment projections.",
        "показатели с годом": "Indicators by year",
        "профессии и зарплаты": "Occupations and wages",
        "межотраслевые потоки": "Industry-to-industry flows",
        "В карточке показателя указаны последнее значение и дата, динамика, сравнение с другими странами и ссылки на метаданные.": "Each indicator card shows its latest value and date, trend, comparisons with other countries, and links to metadata.",
        "динамика и сравнение": "Trend and comparison",
        "Профиль страны связывает торговую структуру, продукты, рынки, сложность экономики и возможные направления роста.": "The Atlas connects a country's trade structure, products and markets with its economic complexity and potential growth areas.",
        "02 / МАТРИЦА": "02 / MATRIX",
        "Какие слои есть у международных продуктов": "Which layers appear in international products",
        "План охватывает девять подсекторов и рассматривает вклад в экономику, занятость, выбросы, энергопотребление и пути декарбонизации.": "The plan covers nine subsectors and examines their economic contribution, employment, emissions, energy use and decarbonisation pathways.",
        "пути декарбонизации": "Decarbonisation pathways",
        "Восемь слоёв отраслевого профиля.": "Eight layers in an industry profile.",
        "Главная страница остаётся отправной точкой. Профили отраслей раскрывают детали по единой структуре для энергетики, космоса, АПК, водного сектора и следующих направлений.": "The home page remains the starting point. Industry profiles use a shared structure for energy, space, agriculture, water and future sectors.",
        "Открыть отраслевые профили ↗": "Open industry profiles ↗",
        "Описание отрасли": "Industry overview",
        "Что это за отрасль и почему она важна сейчас.": "What the industry is and why it matters now.",
        "Методика, дата, реестр источников и экспорт данных.": "Methodology, date, source register and data export.",
        "исследование · сентябрь 2026": "Research · September 2026",
        "Отчёт MTI описывает разработку и внедрение Industry Transformation Maps в 23 ключевых секторах, охватывавших около 80% экономики.": "The MTI report documents the development and implementation of Industry Transformation Maps for 23 key sectors, which at the time covered about 80% of the economy.",
        "23 ключевых сектора": "23 key sectors",
        "около 80% экономики": "about 80% of the economy",
        "Выраженный продуктовый слой": "Prominent product layer",
        "Вспомогательный или отсутствующий слой": "Auxiliary or missing layer",
        "● — выраженный продуктовый слой; ○ — вспомогательный или отсутствующий слой. Матрица оценивает публичный интерфейс и документацию, а не полноту внутренних данных.": "● — a clearly represented product layer; ○ — an auxiliary or missing layer. The matrix evaluates the public interface and documentation, not the completeness of internal data.",
        "Срез": "Snapshot",
        "Практика": "Practice",
        "Тема": "Theme",
        "Показано": "Shown",
        "процент": "percent",
        "процента": "percent",
        "процентов": "percent",
        "; базовый маршрутный контракт:": "; baseline route contract:",
        "Выпуск qz-energy-newsroom-4100f6a1-20260826 · данные на 6 августа": "Release qz-energy-newsroom-4100f6a1-20260826 · data as of August 6",
        "Контракт принятия QazStack": "QazStack acceptance contract",
        "Манифест Platform": "Platform manifest",
        "Продуктовый контракт QazStack": "QazStack product contract",
        "25 августа 2026": "August 25, 2026",
        "Выпуск 2026-08-21.1 · данные на 24 августа": "Release 2026-08-21.1 · data as of August 24",
        "Выпуск 2026-08-25.2 · данные на 25 августа": "Release 2026-08-25.2 · data as of August 25",
        "Выпуск qazgeo-20260825T102556931z · данные на 25 августа": "Release qazgeo-20260825T102556931z · data as of August 25",
        "выпуск 2026-08-25.2": "release 2026-08-25.2",
        "проверенных фактов": "verified facts",
        "фактов": "facts",
    },
}
HTML_PAGES = ("index.html", "industry.html", "benchmarks.html", "publication.html")
JS_FILES = (
    "locale.js",
    "site-shell.js",
    "app.js",
    "qazgeo-map.js",
    "profile-view.js",
    "industry-data.js",
    "industry.js",
)


def normalize(value: str) -> str:
    return " ".join(str(value).split()).strip()


def is_copy(value: str) -> bool:
    value = normalize(value)
    if len(value) < 2 or not CYRILLIC.search(value):
        return False
    if any(marker in value for marker in ("${", "=>", "locale.", "escapeHtml", "provider.", "snapshot.", "state ===", "data/")):
        return False
    return True


class CopyParser(HTMLParser):
    def __init__(self) -> None:
        super().__init__(convert_charrefs=True)
        self.skip = 0
        self.values: set[str] = set()

    def handle_starttag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        if tag in {"script", "style"}:
            self.skip += 1
        for name, value in attrs:
            if value and name in {"aria-label", "title", "alt", "placeholder", "content"}:
                if is_copy(value):
                    self.values.add(normalize(value))

    def handle_endtag(self, tag: str) -> None:
        if tag in {"script", "style"} and self.skip:
            self.skip -= 1

    def handle_data(self, data: str) -> None:
        if not self.skip and is_copy(data):
            self.values.add(normalize(data))


def add_json_values(value: object, output: set[str]) -> None:
    if isinstance(value, str):
        if is_copy(value):
            output.add(normalize(value))
    elif isinstance(value, dict):
        for item in value.values():
            add_json_values(item, output)
    elif isinstance(value, list):
        for item in value:
            add_json_values(item, output)


def add_js_strings(source: str, output: set[str]) -> None:
    for match in JS_STRING.finditer(source):
        quote, body = match.groups()
        if quote == "`":
            value = body
        else:
            try:
                value = ast.literal_eval(match.group(0))
            except (SyntaxError, ValueError):
                value = body
        value = TEMPLATE_EXPR.sub(" ", value)
        for fragment in re.split(r"\s{2,}|[<>]", value):
            if is_copy(fragment):
                output.add(normalize(fragment))


def source_inventory() -> list[str]:
    values: set[str] = set()
    for filename in HTML_PAGES:
        parser = CopyParser()
        parser.feed((ROOT / filename).read_text(encoding="utf-8"))
        parser.close()
        values.update(parser.values)
    for filename in JS_FILES:
        add_js_strings((ROOT / filename).read_text(encoding="utf-8"), values)
    for directory in (ROOT / "content", ROOT / "data"):
        for path in sorted(directory.glob("*.json")):
            if path == CATALOG:
                continue
            try:
                add_json_values(json.loads(path.read_text(encoding="utf-8")), values)
            except json.JSONDecodeError:
                continue
    return sorted(values)


def inventory_hash(values: Iterable[str]) -> str:
    payload = "\n".join(values).encode("utf-8")
    return hashlib.sha256(payload).hexdigest()


def translate_batch(values: list[str], target: str) -> dict[str, str]:
    joined = f"\n{SPLIT}\n".join(values)
    query = urlencode({"client": "gtx", "sl": "ru", "tl": target, "dt": "t", "q": joined})
    request = Request(
        f"https://translate.googleapis.com/translate_a/single?{query}",
        headers={"User-Agent": "qaz-industries-locale-builder/1.0"},
    )
    with urlopen(request, timeout=30) as response:
        payload = json.loads(response.read().decode("utf-8"))
    translated = "".join(part[0] for part in (payload[0] or []) if part and part[0])
    pieces = [normalize(item) for item in translated.split(SPLIT)]
    if len(pieces) != len(values):
        raise RuntimeError(f"translation segment mismatch for {target}: {len(values)} -> {len(pieces)}")
    return dict(zip(values, pieces))


def batches(values: list[str], max_chars: int = 1600) -> list[list[str]]:
    result: list[list[str]] = []
    current: list[str] = []
    size = 0
    for value in values:
        addition = len(value) + len(SPLIT) + 2
        if current and size + addition > max_chars:
            result.append(current)
            current = []
            size = 0
        current.append(value)
        size += addition
    if current:
        result.append(current)
    return result


def derived_translation(value: str, locale: str) -> str | None:
    """Translate stable numeric AVDS receipt labels without network access."""
    match = AVDS_BADGE_LABEL.fullmatch(value)
    if not match:
        return None
    fields = match.groupdict()
    if locale == "kk-KZ":
        return (
            f"AVDS {fields['version']} жалпы қамтуы: {fields['coverage']} пайыз; "
            f"негізгі маршруттық келісімшарт: {fields['routes']} пайыз"
        )
    if locale == "en-US":
        return (
            f"AVDS {fields['version']} overall coverage: {fields['coverage']} percent; "
            f"baseline route contract: {fields['routes']} percent"
        )
    return None


def write_catalog() -> None:
    values = source_inventory()
    if not values:
        raise SystemExit("locale catalog: source inventory is empty")
    previous: dict[str, dict[str, str]] = {}
    if CATALOG.is_file():
        try:
            existing = json.loads(CATALOG.read_text(encoding="utf-8"))
            translations = existing.get("translations") or {}
            previous = {
                locale: mapping
                for locale, mapping in translations.items()
                if isinstance(mapping, dict)
            }
        except (OSError, json.JSONDecodeError):
            previous = {}
    translated: dict[str, dict[str, str]] = {"ru-RU": {value: value for value in values}}
    for locale, target in TARGETS.items():
        locale_values = {
            value: previous.get(locale, {}).get(value, "")
            for value in values
            if isinstance(previous.get(locale, {}).get(value), str) and previous[locale][value].strip()
        }
        locale_values.update({
            key: value
            for key, value in MANUAL_OVERRIDES.get(locale, {}).items()
            if key in values and key not in locale_values
        })
        for value in values:
            if value not in locale_values:
                translated_value = derived_translation(value, locale)
                if translated_value:
                    locale_values[value] = translated_value
        missing = [value for value in values if value not in locale_values]
        if missing:
            work = batches(missing)
            with ThreadPoolExecutor(max_workers=5) as executor:
                futures = {executor.submit(translate_batch, batch, target): batch for batch in work}
                for future in as_completed(futures):
                    locale_values.update(future.result())
        locale_values.update({key: value for key, value in MANUAL_OVERRIDES.get(locale, {}).items() if key in locale_values})
        if set(locale_values) != set(values) or any(not value for value in locale_values.values()):
            raise SystemExit(f"locale catalog: incomplete {locale}")
        translated[locale] = dict(sorted(locale_values.items()))
    catalog = {
        "schema_version": "qaz-industries-ui-locale-v1",
        "product_id": "qaz-industries",
        "source_locale": "ru-RU",
        "supported_locales": ["ru-RU", "kk-KZ", "en-US"],
        "inventory": {"source_count": len(values), "source_sha256": inventory_hash(values)},
        "policy": "Interface and public source metadata are translated locally; proper names, URLs, units and source identifiers stay stable.",
        "translations": translated,
    }
    CATALOG.write_text(json.dumps(catalog, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(f"locale catalog: wrote {len(values)} source strings")


def check_catalog() -> None:
    catalog = json.loads(CATALOG.read_text(encoding="utf-8"))
    values = source_inventory()
    require = lambda condition, message: (_ for _ in ()).throw(ValueError(message)) if not condition else None
    require(catalog.get("schema_version") == "qaz-industries-ui-locale-v1", "schema")
    require(catalog.get("source_locale") == "ru-RU", "source locale")
    require(catalog.get("supported_locales") == ["ru-RU", "kk-KZ", "en-US"], "locale matrix")
    inventory = catalog.get("inventory") or {}
    require(inventory.get("source_count") == len(values), "source count drift")
    require(inventory.get("source_sha256") == inventory_hash(values), "source inventory drift")
    translations = catalog.get("translations") or {}
    for locale in ("ru-RU", "kk-KZ", "en-US"):
        mapping = translations.get(locale) or {}
        require(set(mapping) == set(values), f"{locale} translation coverage")
        require(all(isinstance(value, str) and value.strip() for value in mapping.values()), f"{locale} empty translation")
    print(f"locale catalog: OK ({len(values)} source strings × 3 locales)")


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--write", action="store_true")
    args = parser.parse_args()
    try:
        if args.write:
            write_catalog()
        check_catalog()
    except (OSError, ValueError, RuntimeError, json.JSONDecodeError) as error:
        print(f"LOCALE CATALOG FAILED: {error}")
        return 1
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
