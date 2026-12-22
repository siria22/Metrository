import os
from typing import List
from .util import helpers
from .util.helpers import slug as make_slug


class Engine:
    def run(self) -> List[str]:
        return [make_slug(os.getcwd()), helpers.NAME]
