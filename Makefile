.PHONY: run stop restart status logs

run:
	./scripts/open-design-prod.sh run

stop:
	./scripts/open-design-prod.sh stop

restart:
	./scripts/open-design-prod.sh restart

status:
	./scripts/open-design-prod.sh status

logs:
	./scripts/open-design-prod.sh logs
