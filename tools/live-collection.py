"""Read the three collection datasets with umadump library modules."""
import json
import re
import sys
from pathlib import Path

sys.path.insert(0, sys.argv[1])

from extractors.cards import extract_card_data, extract_support_cards, resolve_card_data, resolve_support_cards
from extractors.trained_chara import extract_trained_chara_data, resolve_trained_chara_data
from il2cpp_runtime import build_resolver
from logger import logger
from memory import LiveTargetNotReadyError, TransientMemoryReadError, WindowsProcessMemory
from schema_validation import TransientRuntimeValidationError
from singleton_roots import (
    ExtractionContext, ResolvedSingletonRoots, WORKDATAMANAGER_SINGLETON_SPEC,
    build_singleton_generic_index, resolve_singleton_static_fields,
)

logger.disabled = True


def steam_build(source):
    try:
        manifest = Path(source.exe_path()).parents[2] / "appmanifest_3224770.acf"
        with manifest.open(encoding="utf-8-sig") as file:
            match = re.search(r'"buildid"\s+"([0-9]{1,20})"', file.read(32768))
        return match.group(1) if match else None
    except (OSError, RuntimeError, IndexError, UnicodeError):
        return None


def collection():
    with WindowsProcessMemory() as source:
        resolver = build_resolver(source, wait_for_runtime=True, allow_metadata_fallback=False)
        index = build_singleton_generic_index(resolver.meta_reg)
        spec = WORKDATAMANAGER_SINGLETON_SPEC
        anchor = resolve_singleton_static_fields(resolver, spec, index)
        if not anchor:
            return {"status": "waiting", "stage": "collection-root"}
        source.clear_cache()
        instance = anchor.contents._instance
        if not instance:
            return {"status": "waiting", "stage": "collection-instance"}
        context = ExtractionContext(ResolvedSingletonRoots(
            singleton_statics={spec.name: anchor}, instances={spec.name: instance},
        ))
        user = context.work_data_manager.fields.userData
        if not user or not (viewer_id := user.contents.fields.viewerId.value):
            return {"status": "waiting", "stage": "account"}
        build = steam_build(source)
        files = {}
        for name, resolve, extract in (
            ("trained_chara_data.json", resolve_trained_chara_data, extract_trained_chara_data),
            ("support_card_data.json", resolve_support_cards, extract_support_cards),
            ("card_data.json", resolve_card_data, extract_card_data),
        ):
            source.clear_cache()
            with source.observe_reads() as observation:
                data = resolve(context)
                if data is None:
                    continue
                rows = extract(data)
                observation.validate()
                files[name] = {"viewerId": viewer_id, "game_version": build, "data": rows}
        if not files:
            return {"status": "waiting", "stage": "collection"}
        status = "ok" if len(files) == 3 else "partial"
        if "--check" in sys.argv:
            return {"status": status, "counts": {name: len(value["data"]) for name, value in files.items()}}
        return {"status": status, "files": files}


try:
    result = collection()
except ProcessLookupError:
    result = {"status": "offline"}
except PermissionError:
    result = {"status": "denied"}
except (LiveTargetNotReadyError, TransientMemoryReadError, TransientRuntimeValidationError) as error:
    result = {"status": "denied" if "0xC0000022" in str(error) else "waiting", "stage": type(error).__name__}
except (OSError, ValueError, RuntimeError) as error:
    cause = error
    status = "incompatible"
    while cause is not None:
        if getattr(cause, "winerror", None) == 5 or any(code in str(cause) for code in ("WinError 5]", "0xC0000022")):
            status = "denied"
            break
        cause = cause.__cause__
    result = {"status": status}

print(json.dumps(result, separators=(",", ":"), ensure_ascii=True))
