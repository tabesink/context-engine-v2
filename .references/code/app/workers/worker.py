from redis import Redis
from rq import Worker

from app.core.config import get_settings
from app.workers.queue import INDEXING_QUEUE_NAME


def main() -> None:
    settings = get_settings()
    connection = Redis.from_url(settings.redis_url)
    worker = Worker([INDEXING_QUEUE_NAME], connection=connection)
    worker.work()


if __name__ == "__main__":
    main()

