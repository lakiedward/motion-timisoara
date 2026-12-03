# Early course live location

An assigned coach can explicitly start sharing from 30 minutes before a scheduled course session until 15 minutes after it ends. The same window governs the coach control, the club's session list and the server's session lifecycle. A parent can view a shared location after consenting if their child has an active enrollment in the course, independent of the attendance mark. Camp sharing keeps its arrival and timing rules.

The coach consent prompt describes the audience. The client includes that audience in the explicit start request and the server saves it with the share. Existing shares and older clients retain their original audience until the coach opts in from an updated client. The database checks active enrollment and parent consent on point reads.
