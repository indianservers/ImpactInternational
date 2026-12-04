import getpass
import subprocess
import sys

import paramiko

command = ["tools/ici_card_template.py", "install"] if sys.argv[1:] == ["card"] else ["tools/import_roster.py", *sys.argv[1:]]
sql = (open("tools/keep_empty_regions.sql", "rb").read() if sys.argv[1:] == ["empty-regions"]
       else subprocess.check_output([sys.executable, "-X", "utf8", *command]))
with paramiko.SSHClient() as ssh:
    ssh.load_host_keys(".infra/impact-known-hosts")
    ssh.connect("164.92.119.35", username="root", password=getpass.getpass("SSH password: "),
                look_for_keys=False, allow_agent=False, timeout=10)
    stdin, stdout, stderr = ssh.exec_command(
        "runuser -u impact-db -- /usr/lib/postgresql/18/bin/psql -X -qAt "
        "-h /mnt/volume_sfo3_1785477034157/impact-members/run -p 5545 -d clubs_impact "
        "-v ON_ERROR_STOP=1")
    stdin.write(sql)
    stdin.channel.shutdown_write()
    print(stdout.read().decode())
    errors = stderr.read().decode()
    print("\n".join(line for line in errors.splitlines() if line.startswith("ERROR:")), file=sys.stderr)
    sys.exit(stdout.channel.recv_exit_status())
