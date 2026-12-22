import re
import importlib

NAME = "helpers"
# Dynamic imports are left out of the expected edges (RISKS K3).
core = importlib.import_module("shop.core")


def slug(text):
    return re.sub(r"\W+", "-", text)
