
This file was created on 11/28/2024 by Juana M. Martínez-Heredia
 

GENERAL INFORMATION
------------------

1. Dataset title:
Experimental dataset of charge and discharge tests of a LiFePO4 rechargeable battery


2. Authorship:

	Name: Pérez Vega-Leal, Alfredo
	Institution: Universidad de Sevilla
	Email: alperez@us.es
	ORCID: 0000-0002-4761-5147   

	Name:  Perales Esteve, Manuel A.
	Institution: Universidad de Sevilla
	Email: mperales@us.es
	ORCID: 0000-0001-9264-8418 

	Name: Martínez-Heredia, Juana M.
	Institution: Universidad de Sevilla
	Email: jmmh@us.es
	ORCID: 0000-0002-0459-6839 


DESCRIPTION
----------

1. Dataset language:
English

2. Abstract:
An experiment designed to characterize the durability, efficiency and stability of a 32700 LiFePO4 battery has been performed under specific operating conditions, simulating realistic use and evaluating its performance over hundreds of cycles. 
Here, experimental data for this experiment are compiled.The battery has been subjected to charge and discharge tests.  

3. Keywords: 
Rechargeable battery; charge; discharge

4. Date of data collection (fecha única o rango de fechas):
2024

5. Publication Date:
28-11-2024
 
6. Grant information:

	Grant Agency [Organismo financiador]: Ministerio de Ciencia e Innovación and Agencia Estatal de Investigación (España) (MCIN/AEI/10.13039/501100011033) and by  ‘‘European Union NextGenerationEU/PRTR’‘
	Grant Number [Código del proyecto]: TED2021-129558B-C22

ACCESS INFORMATION
------------------------

1. Creative Commons License of the dataset:
CC BY-NC-SA  


2. Dataset DOI:
[ Obligatorio]


METHODOLOGICAL INFORMATION
-----------------------

1. Description of the methods used to collect and generate the data:

Description of the test bench:
- Charging process: Sorensen DLM 20-30 power supply connected to the 32700 LiFePO4 battery. 
- Discharge process: BK Precision 8614 programmable load connected to the 32700 LiFePO4 battery. 

Description of the charge and discharge experiment: Automatic tests consisting of 579 charge and discharge cycles, with a 20-minute pause between each process. 
- The charging process is performed with a constant charging current of 6 A until the battery reaches a voltage of 3.65V (maximum charging voltage). After this, a charge is carried out with a constant charge voltage of 3.65V until the charge current reaches 0.5A. (CC-CV charge profile) 
- The discharge process was set at a discharge current of 6 A and a cutoff voltage of 2.5 V. 
- Rest time: After each charge or discharge process, a rest time of 20 minutes was established.


FILE OVERVIEW 
----------------------


1. File list:

	File name: ENSAYOSBATERIA.zip
	Description: A zip file that contains a folder "ENSAYOSBATERIA". The "ENSAYOSBATERIA" folder contains .txt files generated
 	during automatic tests. Inside this folder, there are two subfolders: "cargasVF" and "descargasVF". 
	- The "cargasVF" folder contains the files corresponding to the battery charging processes in each cycle. 
	- The "descargasVF" folder stores the files related to the battery discharging processes in each cycle. 
	- The data recorded during the rest times are saved in the battery discharging files.

2. File name format: 

- Text files (.txt) follow the following name format: "CARGAn" for charge and "DESCARGAn" for discharge, where n indicates the cycle number. 
- Example: "CARGA48" and "DESCARGA48" correspond to the cycle number 48, indicating the charging and discharging phases, respectively.

3. Structure of each of the .txt files:
 
Each file contains data organized in 5 columns as follows. 
- First column: Battery voltage (in Volts). 
- Second column: Charging current (in Amps). 
- Third column: Discharging current (in Amps). 
- Fourth column: Temperature (in degrees Celsius). 
- Fifth column: Timestamp in seconds.

4. File example:

- CARGA48.txt:

	3.021	6.002	0.000	23.713	3808302570.435
	3.039	6.005	0.000	23.812	3808302571.435
	.	.	.	.	.
	.	.	.	.	.	
	.	.	.	.	.
	3.648	0.506	0.002	34.231	3808306035.435
	3.648	0.506	0.002	34.211	3808306036.435


- DESCARGA48.txt:

	(rest after a battery charge)
	3.613	0.000	0.002	34.211	3808306037.435 
	3.603	0.000	0.002	34.270	3808306038.436
	.	.	.	.	.	
	.	.	.	.	.
	.	.	.	.	.
	(discharge)
	3.000	0.000	5.999	33.739	3808310417.435
	2.999	0.000	5.999	33.641	3808310418.435
	.	.	.	.	.
	.	.	.	.	.	
	.	.	.	.	.
	(rest after a battery discharge)
	2.770	0.000	0.002	30.092	3808311837.435
	2.770	0.000	0.003	30.190	3808311838.435


MORE INFORMATION
--------------
 
- In some charging files, for example "CARGA170", the charging process lasted approximately 18 minutes, because the battery was already previously charged. 
- The discharge processes corresponding to cycles 164 to 168 were carried out at a constant current of 1 A, with scheduled interruptions every 30 minutes, for a period of 10 minutes per pause. 
- The discharge processes of cycles 181 to 183 were carried out at a constant current of 1 A without interruptions. 
- The first charge and discharge file recorded in this document corresponds to cycle number 48 since the battery was previously subjected to 47 manual charge/discharge cycles.
